import { EventEmitter } from 'node:events';

export const orderEvents = new EventEmitter();
orderEvents.setMaxListeners(100);

export interface OrderUpdateEvent {
  orderId: string;
  userId: number;
  status: string;
  etaMinutes: number;
  updatedAt: string;
}

export function emitOrderUpdate(event: OrderUpdateEvent) {
  orderEvents.emit(`order:${event.orderId}`, event);
  orderEvents.emit(`user:${event.userId}`, event);
}
