export type Actor = 'CUSTOMER' | 'ADMIN' | 'SYSTEM';
/** Append one row to the order's status history. Call inside the same transaction as the change itself. */
export const recordStatus = (tx: any, orderId: string, from: string | null, to: string, actor: Actor, actorId?: string, note?: string) =>
  tx.orderStatusEvent.create({ data: { orderId, fromStatus: from, toStatus: to, actorType: actor, actorId, note } });
