import type { Server as HttpServer } from 'node:http';
import { Server } from 'socket.io';
import { config } from './config.js';
import { verifyToken } from './middleware/auth.js';
import { logger } from './logger.js';

let io: Server | null = null;

export function initRealtime(http: HttpServer) {
  io = new Server(http, { cors: { origin: config.WEB_ORIGIN.split(','), credentials: true } });
  io.use(async (socket, next) => {
    try {
      const user = await verifyToken(String(socket.handshake.auth?.token ?? ''));
      socket.data.userId = user.id;
      next();
    } catch { next(new Error('unauthorized')); }
  });
  io.on('connection', (s) => { s.join(`user:${s.data.userId}`); });
  logger.info('socket.io ready');
}

/** Push an event to one user's browser tabs only. */
export function emitToUser(userId: string, event: 'call:update' | 'campaign:update', payload: Record<string, unknown>) {
  io?.to(`user:${userId}`).emit(event, payload);
}
