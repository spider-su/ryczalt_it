// Keep profile changes and invoice writes in order. Network requests stay outside the queue.
let pending: Promise<unknown> = Promise.resolve();
let revision = 0;

export function serializeCompanyWrite<T>(action: () => Promise<T>): Promise<T> {
  const result = pending.then(action);
  pending = result.catch(() => {});
  return result;
}

export function companyRevision(): number {
  return revision;
}

export function changeCompany<T>(action: () => Promise<T>): Promise<T> {
  return serializeCompanyWrite(async () => {
    revision += 1;
    return action();
  });
}
