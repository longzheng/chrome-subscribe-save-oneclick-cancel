import { beforeSubmission, hasLandingAlert, waitForConfirmation } from './cancelCompletion';
import { destination, discover, loadedDelivery } from './deliveries';
import { openDialog, prepareSubmit, type Dialog } from './editSubscription';
import { CancellationError, current, LIST_PATH, type Command, type Job, type Message, type Reply } from './job';
import { waitFor } from './common';
import { asSubscription, checkCard, DETAIL, snapshot, type Card } from './subscriptionCard';
import { Controls, type Selection } from './subscriptions';
import { Panel } from './ui';
import { t } from './messages';

function accountLabel() {
    return document
        .querySelector('#nav-link-accountList-nav-line-1, #nav-link-accountList .nav-line-1')
        ?.textContent?.trim()
        .replace(/\s+/g, ' ');
}

async function request(command: Command) {
    const reply = await chrome.runtime.sendMessage<Message, Reply>({ ...command, accountLabel: accountLabel() });
    if ('error' in reply) throw new CancellationError(reply.error);
    return reply.job;
}

class Cancellation {
    private job: Job | null = null;
    private task?: AbortController;
    private running?: Promise<void>;
    private readonly controls = new Controls((selection) => this.run((signal) => this.select(selection, signal)));
    private readonly panel = new Panel(
        (action) => {
            if (action === 'stop' || action === 'dismiss') void this.stop(action === 'stop');
            else this.run((signal) => this.resolve(action, signal));
        },
        (token, compact) => {
            // Resizing is cosmetic. If saving fails, the next page simply opens at full size.
            void request({ type: 'view', token, compact }).catch(() => undefined);
        },
    );

    start() {
        this.controls.start();
        this.visit(
            performance
                .getEntriesByType('navigation')
                .some((entry) => entry instanceof PerformanceNavigationTiming && entry.type === 'navigate'),
        );
        // The user opening another dialog must cancel any outstanding wait for a tile's edit dialog.
        const interrupt = (event: Event) => {
            if (!event.isTrusted || event.composedPath().includes(this.panel.host)) return;
            if (event instanceof KeyboardEvent && !['Enter', ' ', 'Escape'].includes(event.key)) return;
            if (this.job?.phase === 'opening' || this.job?.phase === 'preparing' || this.job?.phase === 'submitted') {
                this.task?.abort(new CancellationError('interrupted'));
            }
        };
        for (const type of ['pointerdown', 'click', 'keydown']) window.addEventListener(type, interrupt, true);
        window.addEventListener('pagehide', () => {
            this.task?.abort();
            this.controls.disconnect();
            this.panel.hide();
        });
        window.addEventListener('pageshow', (event) => {
            if (event.persisted) {
                this.controls.start();
                this.visit(false);
            }
        });
        window.addEventListener('popstate', () => {
            this.task?.abort(new CancellationError('interrupted'));
            this.controls.refresh();
        });
    }

    private run(work: (signal: AbortSignal) => Promise<void>) {
        if (this.task) return;
        const task = new AbortController();
        this.task = task;
        const previousFocus = document.activeElement;
        this.controls.setBusy(true);
        this.running = work(task.signal)
            .catch(async (error: unknown) => {
                if (task.signal.aborted && !(task.signal.reason instanceof CancellationError)) return;
                const problem = error instanceof CancellationError ? error.reason : 'storage';
                if (problem === 'accountChanged' || problem === 'expired') {
                    this.job = null;
                    this.panel.message(t('stopped'), t(problem));
                    return;
                }
                const job = this.job;
                if (job?.phase === 'opening' || job?.phase === 'submitted') {
                    await this.change({ type: 'pause', token: job.token, problem });
                    return;
                }
                if (job?.phase === 'preparing' || job?.phase === 'delivery') {
                    await request({ type: 'clear', token: job.token });
                    this.job = null;
                }
                this.panel.message(t('pausedTitle'), t(problem));
            })
            .catch(() => {
                this.panel.message(t('unavailable'), t('storage'));
            })
            .finally(() => {
                if (this.task !== task) return;
                this.task = undefined;
                this.controls.setBusy(Boolean(this.job && this.job.phase !== 'done'));
                if (
                    !this.job &&
                    previousFocus instanceof HTMLButtonElement &&
                    previousFocus.matches('[data-oneclick-control]') &&
                    document.activeElement === document.body
                )
                    previousFocus.focus();
            });
    }

    private async change(command: Command) {
        this.job = await request(command);
        if (!this.job) throw new CancellationError('expired');
        if (this.job.items.length) this.panel.render(this.job);
        return this.job;
    }

    private visit(fresh: boolean) {
        this.run(async (signal) => {
            const job = await request({ type: 'visit', fresh, landingAlert: hasLandingAlert() });
            this.job = job;
            if (!job) return;
            signal.throwIfAborted();
            if (job.phase === 'preparing') {
                this.panel.message(t('loading'), t('loadingInfo'), true);
                const loaded = await loadedDelivery(signal);
                this.panel.hide();
                const cards = await this.review(loaded);
                if (!cards.length) {
                    await request({ type: 'clear', token: job.token });
                    this.job = null;
                    return;
                }
                cards.forEach(checkCard);
                await this.prepareDelivery(cards, signal);
                return;
            }
            this.panel.render(job);
            const item = current(job);
            if (!item) return;
            if (job.phase === 'submitted') {
                await waitForConfirmation(item, signal);
                await this.confirmed(job, signal);
            } else if (job.phase === 'opening') {
                const card = await waitFor(() => this.controls.findOnList(item), signal, 'missing');
                await this.submit(job, await openDialog(card, signal), signal);
            }
        });
    }

    private async review(cards: Card[]) {
        if (!cards.length) throw new CancellationError('missing');
        const names = cards.map((card, index) => card.name || `Subscription ${index + 1}`);
        const selected = await this.panel.confirm('batch', names);
        return cards.filter((_, index) => selected?.has(index));
    }

    private async select(selection: Selection, signal: AbortSignal) {
        if (this.job && this.job.phase !== 'done') return;
        this.job = null;
        this.panel.hide();
        if (selection.kind === 'hub') {
            const url = destination(selection.hub);
            if (!url) throw new CancellationError('changed');
            await this.change({ type: 'prepare', destination: url });
            if (!selection.hub.isConnected || destination(selection.hub) !== url)
                throw new CancellationError('changed');
            signal.throwIfAborted();
            location.assign(url);
            return;
        }

        const cards = selection.kind === 'item' ? [selection.card] : await this.review(snapshot(selection.scope));
        const first = cards[0];
        if (!first) return;
        signal.throwIfAborted();
        cards.forEach(checkCard);
        if (first.scope.matches(DETAIL)) {
            await this.change({ type: 'prepare' });
            await this.prepareDelivery(cards, signal);
        } else {
            const job = await this.change({ type: 'start', items: cards.map(asSubscription) });
            await this.submit(job, await openDialog(first, signal), signal);
        }
    }

    private async prepareDelivery(cards: Card[], signal: AbortSignal) {
        const token = this.job?.token;
        if (!token) throw new CancellationError('expired');
        const { items, dialog } = await discover(cards, signal, (index) => {
            this.panel.message(t('checking'), t('reading', index + 1, cards.length), true);
        });
        const job = await this.change({ type: 'start', token, items });
        await this.submit(job, dialog, signal);
    }

    private async submit(job: Job, dialog: Dialog, signal: AbortSignal) {
        const item = current(job);
        if (!item) throw new CancellationError('expired');
        const click = await prepareSubmit(dialog, item.id, signal);
        const account = accountLabel();
        const pending = await this.change({ type: 'submit', token: job.token, id: item.id });
        if (account !== accountLabel()) {
            await request({ type: 'clear', token: job.token });
            throw new CancellationError('accountChanged');
        }
        const previous = beforeSubmission();
        click();
        await waitForConfirmation(item, signal, previous);
        await this.confirmed(pending, signal);
    }

    private async confirmed(job: Job, signal: AbortSignal) {
        signal.throwIfAborted();
        const item = current(job);
        if (!item) throw new CancellationError('expired');
        await this.change({ type: 'confirm', token: job.token, id: item.id });
        signal.throwIfAborted();
        location.assign(LIST_PATH);
    }

    private async resolve(action: 'retry' | 'skip', signal: AbortSignal) {
        const job = this.job;
        if (!job || job.phase !== 'paused') return;
        if (
            action === 'retry' &&
            job.uncertain &&
            !(await this.panel.confirm('retry', [current(job)?.name ?? t('fallback', 1)]))
        )
            return;
        signal.throwIfAborted();
        const next = await this.change({ type: action, token: job.token });
        signal.throwIfAborted();
        if (next.phase === 'returning') location.assign(LIST_PATH);
    }

    private async stop(showSummary: boolean) {
        this.task?.abort();
        await this.running;
        const job = this.job;
        if (job) {
            try {
                await request({ type: 'clear', token: job.token });
            } catch (error) {
                if (!(error instanceof CancellationError && error.reason === 'expired')) {
                    this.panel.message(t('closeTab'), t('storage'));
                    return;
                }
            }
        }
        this.job = null;
        this.controls.setBusy(false);
        if (showSummary && job?.items.length) this.panel.render(job, true);
        else this.panel.hide();
    }
}

export function start() {
    new Cancellation().start();
}
