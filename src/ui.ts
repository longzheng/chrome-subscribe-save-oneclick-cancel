import { current, type Job } from './job';
import { displayName, language, t } from './messages';
import styles from './panel.css?inline';

const paths = {
    cancel: 'M9 4a8.5 8.5 0 0 1 11 5l1-5M20 9l-5-1M15 20A8.5 8.5 0 0 1 4 15l-1 5M4 15l5 1M4 4l16 16',
    close: 'M6 6l12 12M6 18 18 6',
    minimize: 'M5 12h14',
    expand: 'm6 15 6-6 6 6',
    active: 'M21 12a9 9 0 1 1-9-9',
    waiting: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z',
    confirmed: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Zm-13 0 3 3 5-6',
    paused: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM12 7v6m0 3v.1',
    skipped: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM8 12h8',
    product: 'm12 2 9 5v10l-9 5-9-5V7l9-5ZM3 7l9 5 9-5m-9 5v10M7.5 4.5l9 5',
};

function icon(name: keyof typeof paths) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const path = document.createElementNS(svg.namespaceURI, 'path');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '1.9');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');
    path.setAttribute('d', paths[name]);
    svg.append(path);
    return svg;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, text?: string, className?: string) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
}

function button(text: string, click: () => void, style?: string) {
    const node = el('button', text, style);
    node.type = 'button';
    node.addEventListener('click', (event) => {
        event.preventDefault();
        event.stopPropagation();
        if (event.isTrusted && node.isConnected && !node.disabled) click();
    });
    return node;
}

export function control(kind: 'item' | 'list' | 'delivery', click: () => void) {
    const node = button('', click);
    node.setAttribute('data-oneclick-control', kind);
    node.setAttribute(kind === 'list' ? 'data-oneclick-cancel-all-button' : 'data-oneclick-cancel-button', 'true');
    node.append(icon('cancel'), el('span'));
    return node;
}

function iconButton(name: 'close' | 'expand' | 'minimize', label: string, action: () => void) {
    const node = button('', action, 'icon');
    node.setAttribute('aria-label', label);
    node.title = label;
    node.append(icon(name));
    return node;
}

function header(text = t('brand')) {
    const bar = el('header');
    const brand = el('span', '', 'brand');
    brand.setAttribute('aria-hidden', 'true');
    bar.append(brand, el('span', text));
    return bar;
}

function row(name: string, state: keyof typeof paths | 'unverified', status?: string) {
    const li = el('li', '', state);
    const label = el('span', name, 'name');
    label.title = name;
    li.append(icon(state === 'unverified' ? 'paused' : state), label);
    if (status) li.append(el('small', status));
    return li;
}

function checkbox(label: string, onChange: (checked: boolean) => void) {
    const wrapper = el('label');
    const box = el('input');
    box.type = 'checkbox';
    box.checked = true;
    box.addEventListener('click', (event) => {
        if (!event.isTrusted) {
            event.preventDefault();
            return;
        }
        onChange(box.checked);
    });
    const name = el('span', label, 'name');
    name.title = label;
    wrapper.append(box, name);
    return { wrapper, box };
}

type Action = 'retry' | 'skip' | 'stop' | 'dismiss';

export class Panel {
    readonly host = el('div');
    private readonly root = this.host.attachShadow({ mode: 'open' });
    private readonly surface = el('section', '', 'surface');
    private compact?: boolean;

    constructor(
        private readonly onAction: (action: Action) => void,
        private readonly onResize: (token: string, compact: boolean) => void,
    ) {
        this.host.setAttribute('data-oneclick-panel', '');
        this.host.lang = language;
        this.root.append(el('style', styles), this.surface);
        this.surface.setAttribute('aria-label', t('progress'));
        this.surface.hidden = true;
        if (typeof this.surface.showPopover === 'function') this.surface.popover = 'manual';
    }

    private mount() {
        if (!this.host.isConnected) document.body.append(this.host);
    }

    private show(bar: HTMLElement, main?: HTMLElement, footer?: HTMLElement) {
        this.mount();
        this.surface.replaceChildren(bar);
        if (main) this.surface.append(main);
        if (footer) this.surface.append(footer);
        this.surface.classList.toggle('compact', !main);
        this.surface.hidden = false;
        if (this.surface.popover === 'manual' && !this.surface.matches(':popover-open')) this.surface.showPopover();
    }

    hide() {
        this.compact = undefined;
        this.root.querySelector('dialog')?.close();
        this.surface.hidden = true;
        this.host.remove();
    }

    confirm(kind: 'batch' | 'retry', products: string[]) {
        this.mount();
        const dialog = el('dialog', '', 'surface');
        dialog.setAttribute('aria-labelledby', 'review-title');
        dialog.setAttribute('aria-describedby', 'review-copy');
        const bar = header();
        const main = el('main');
        const heading = el('h2');
        heading.id = 'review-title';
        const copy = el('p', t(kind === 'retry' ? 'retryInfo' : 'description'));
        copy.id = 'review-copy';
        main.append(heading, copy);
        const footer = el('footer');
        const keep = button(t('back'), () => dialog.close());
        keep.autofocus = true;
        bar.append(iconButton('close', t('closeReview'), () => dialog.close()));
        // Only an activation of our confirmation button can authorize a batch.
        // The page can also close a dialog, with any return value.
        const selected = new Set(products.keys());
        let accepted: Set<number> | null = null;
        const inputs: HTMLInputElement[] = [];
        const accept = button(
            '',
            () => {
                if (selected.size && inputs.every((box, i) => box.checked === selected.has(i))) {
                    accepted = new Set(selected);
                }
                dialog.close();
            },
            'danger',
        );
        const list = el('ul');
        if (kind === 'batch' && products.length > 1) {
            const all = checkbox(t('selectAll'), (checked) => {
                for (const [index, box] of inputs.entries()) {
                    box.checked = checked;
                    if (checked) selected.add(index);
                    else selected.delete(index);
                }
                update();
            });
            const counter = el('small');
            const summary = el('div', '', 'selection');
            summary.append(all.wrapper, counter);
            main.append(summary);
            function update() {
                const n = selected.size;
                all.box.checked = n === products.length;
                all.box.indeterminate = n > 0 && n < products.length;
                counter.textContent = t('count', n, products.length);
                heading.textContent = n ? t(n === 1 ? 'reviewOne' : 'reviewMany', n) : t('choose');
                accept.textContent = t(n === 1 ? 'acceptOne' : 'acceptMany', n);
                accept.disabled = n === 0;
            }
            for (const [index, name] of products.entries()) {
                const option = checkbox(displayName(name), (checked) => {
                    if (checked) selected.add(index);
                    else selected.delete(index);
                    update();
                });
                inputs.push(option.box);
                const entry = el('li');
                entry.append(option.wrapper);
                list.append(entry);
            }
            update();
        } else {
            heading.textContent = t(kind === 'retry' ? 'retryQuestion' : 'reviewOne');
            accept.textContent = t(kind === 'retry' ? 'retryConfirm' : 'acceptOne');
            for (const name of products) list.append(row(displayName(name), 'product'));
        }
        main.append(list);
        footer.append(keep, accept);
        dialog.append(bar, main, footer);
        this.root.append(dialog);

        return new Promise<Set<number> | null>((resolve) => {
            dialog.addEventListener(
                'close',
                () => {
                    dialog.remove();
                    resolve(accepted);
                },
                { once: true },
            );
            dialog.showModal();
        });
    }

    message(title: string, text: string, working = false) {
        const main = el('main');
        main.setAttribute('role', working ? 'status' : 'alert');
        main.append(el('h2', title), el('p', text));
        const footer = el('footer');
        footer.append(
            working
                ? button(t('stop'), () => this.onAction('stop'), 'stop')
                : button(t('close'), () => this.onAction('dismiss'), 'primary'),
        );
        this.show(header(), main, footer);
    }

    render(job: Job, stopped = false) {
        const paused = job.phase === 'paused' && !stopped;
        const done = job.phase === 'done' || stopped;
        const active = current(job);
        const pending = stopped && (job.phase === 'submitted' || job.uncertain);
        const items = pending
            ? job.items.map((item) => (item === active ? { ...item, result: 'unverified' as const } : item))
            : job.items;
        const total = items.length;
        const confirmed = items.filter((item) => item.result === 'confirmed').length;
        const finished = items.filter((item) => item.result !== 'waiting').length;
        const count = t('count', finished, total);
        const title = stopped
            ? t('stopped')
            : paused
              ? t('check')
              : done
                ? confirmed === total
                    ? t('complete')
                    : t('finished')
                : total === 1
                  ? t('cancellingOne')
                  : t('cancellingMany');
        this.compact ??= job.compact ?? false;
        if (paused || done) this.compact = false;
        const bar = header(this.compact ? t('compact', finished, total) : undefined);
        if (!done && !paused) {
            bar.append(
                iconButton(this.compact ? 'expand' : 'minimize', this.compact ? t('expand') : t('minimize'), () => {
                    this.compact = !this.compact;
                    this.onResize(job.token, this.compact);
                    this.render(job);
                    this.surface.querySelector<HTMLButtonElement>('.icon')?.focus();
                }),
            );
        }
        if (this.compact) {
            bar.append(button(t('stop'), () => this.onAction('stop'), 'stop'));
            this.show(bar);
            return;
        }
        const main = el('main');
        const heading = el('div', '', 'title');
        heading.setAttribute('role', paused ? 'alert' : 'status');
        heading.append(el('h2', title));
        if (!done) heading.append(el('span', count, 'counter'));
        main.append(heading);
        if (done) {
            const unverified = items.filter((item) => item.result === 'unverified').length;
            const skipped = items.filter((item) => item.result === 'skipped').length;
            const summary = [t('confirmedCount', confirmed, total)];
            if (unverified) summary.push(t('unverifiedCount', unverified));
            if (skipped) summary.push(t('skippedCount', skipped));
            if (stopped && total > finished) summary.push(t('remainingCount', total - finished));
            main.append(el('p', summary.join(' · ')));
            if (pending) main.append(el('p', t('sent'), 'alert'));
        } else {
            const track = el('div', '', paused ? 'track paused' : 'track');
            track.setAttribute('role', 'progressbar');
            track.setAttribute('aria-label', t('reviewed'));
            track.setAttribute('aria-valuemax', String(total));
            track.setAttribute('aria-valuenow', String(finished));
            const fill = el('span');
            fill.style.width = `${(100 * finished) / total}%`;
            track.append(fill);
            main.append(track);
            if (paused) main.append(el('p', t(job.problem ?? 'unclear'), 'alert'));
        }
        const list = el('ul');
        let focusRow: HTMLElement | undefined;
        for (const item of items) {
            const state = item === active && !done ? (paused ? 'paused' : 'active') : item.result;
            const label = {
                active:
                    job.phase === 'returning'
                        ? t('upNext')
                        : job.phase === 'submitted'
                          ? t('confirming')
                          : t('inProgress'),
                waiting: stopped ? t('notStarted') : t('waiting'),
                confirmed: t('confirmed'),
                skipped: t('skipped'),
                paused: t('paused'),
                unverified: t('unverified'),
            }[state];
            const entry = row(displayName(item.name), state, label);
            if (item === active) focusRow = entry;
            list.append(entry);
        }
        main.append(list);
        const footer = el('footer');
        if (done) footer.append(button(t('done'), () => this.onAction('dismiss'), 'primary'));
        else {
            footer.append(button(paused ? t('stop') : t('stopAll'), () => this.onAction('stop'), 'stop'));
            if (paused)
                footer.append(
                    button(t('skip'), () => this.onAction('skip')),
                    button(t('retry'), () => this.onAction('retry'), 'primary'),
                );
        }
        this.show(bar, main, footer);
        if (focusRow) list.scrollTop = focusRow.offsetTop - list.offsetTop - list.clientHeight / 2;
    }
}
