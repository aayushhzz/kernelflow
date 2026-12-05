export class AuthMutex {
  private readonly inFlight = new Map<string, Promise<unknown>>();

  run<T>(profileId: string, refresh: () => Promise<T>): Promise<T> {
    const existing = this.inFlight.get(profileId);
    if (existing) {
      return existing as Promise<T>;
    }

    let promise: Promise<T>;
    try {
      promise = Promise.resolve(refresh());
    } catch (err) {
      promise = Promise.reject(err);
    }

    const tracked = promise.finally(() => {
      if (this.inFlight.get(profileId) === tracked) {
        this.inFlight.delete(profileId);
      }
    });

    this.inFlight.set(profileId, tracked);
    return tracked;
  }
}
