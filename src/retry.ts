// Only retry storage operations. Never repeat a user action or a form submission.
export async function retryFnAsync<T>(fn: () => Promise<T>): Promise<T> {
    for (let attempt = 1; ; attempt++) {
        try {
            return await fn();
        } catch (error) {
            if (attempt === 3) throw error;
            await new Promise((resolve) => setTimeout(resolve, 500));
        }
    }
}
