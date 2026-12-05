export class ArtifactStore {
  private readonly store = new Map<string, unknown>();
  private seq = 0;

  put(artifact: unknown): string {
    const handle = `snap-${++this.seq}`;
    this.store.set(handle, artifact);
    return handle;
  }

  get<T = unknown>(handle: string): T | undefined {
    return this.store.get(handle) as T | undefined;
  }

  has(handle: string): boolean {
    return this.store.has(handle);
  }

  clear(): void {
    this.store.clear();
  }
}
