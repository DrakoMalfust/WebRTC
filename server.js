
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { WebSocket, WebSocketServer } from 'ws';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PUBLIC_DIR = path.join(__dirname, 'public');
const PORT = 8080;

const MAX_MESSAGE_LENGTH = 4000;

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
};

// HTTP-сервер
const server = http.createServer((req, res) => {
  let requestUrl;

  try {
    requestUrl = new URL(
      req.url,
      `http://${req.headers.host || 'localhost'}`
    );
  } catch {
    res.writeHead(400);
    res.end('Bad Request');
    return;
  }

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { Allow: 'GET, HEAD' });
    res.end('Method Not Allowed');
    return;
  }

  let pathname;

  try {
    pathname = decodeURIComponent(requestUrl.pathname);
  } catch {
    res.writeHead(400);
    res.end('Bad Request');
    return;
  }

  if (pathname === '/') {
    pathname = '/index.html';
  }

  const filePath = path.resolve(PUBLIC_DIR, `.${pathname}`);
  const relativePath = path.relative(PUBLIC_DIR, filePath);

  if (
    relativePath.startsWith('..') ||
    path.isAbsolute(relativePath)
  ) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  fs.readFile(filePath, (error, content) => {
    if (error) {
      const status = error.code === 'ENOENT' ? 404 : 500;

      res.writeHead(status);
      res.end(status === 404 ? '404 Not Found' : 'Internal Server Error');
      return;
    }

    const contentType =
      MIME_TYPES[path.extname(filePath).toLowerCase()] ??
      'application/octet-stream';

    res.writeHead(200, {
      'Content-Type': contentType,
      'X-Content-Type-Options': 'nosniff',
    });

    res.end(req.method === 'HEAD' ? undefined : content);
  });
});

// WebSocket-сервер
const wss = new WebSocketServer({
  server,
  maxPayload: 16 * 1024,
});

const clients = new Map();

// Отправка сообщения одному клиенту
function sendToClient(ws, message) {
  if (ws.readyState !== WebSocket.OPEN) {
    return false;
  }

  ws.send(JSON.stringify(message));
  return true;
}

// Рассылка списка пользователей
function broadcastUsers() {
  const payload = {
    type: 'users',
    users: [...clients.keys()],
  };

  for (const ws of clients.values()) {
    sendToClient(ws, payload);
  }
}

// Проверка входящих сообщений
function validateMessage(message) {
  if (!message || typeof message !== 'object' || Array.isArray(message)) {
    return false;
  }

  if (typeof message.to !== 'string' || !clients.has(message.to)) {
    return false;
  }

  switch (message.type) {
    case 'offer':
      return (
        message.offer?.type === 'offer' &&
        typeof message.offer.sdp === 'string'
      );

    case 'answer':
      return (
        message.answer?.type === 'answer' &&
        typeof message.answer.sdp === 'string'
      );

    case 'ice':
      return (
        message.candidate &&
        typeof message.candidate === 'object' &&
        typeof message.candidate.candidate === 'string'
      );

    case 'chat':
      return (
        typeof message.text === 'string' &&
        message.text.length > 0 &&
        message.text.length <= MAX_MESSAGE_LENGTH
      );

    default:
      return false;
  }
}

// Подключение нового пользователя
wss.on('connection', (ws) => {
  const id = randomUUID();

  clients.set(id, ws);

  console.log(`Пользователь ${id} подключился`);

  sendToClient(ws, {
    type: 'welcome',
    id,
  });

  broadcastUsers();

  // Получение сообщений
  ws.on('message', (data) => {
    let message;

    try {
      message = JSON.parse(data.toString());
    } catch {
      console.warn(`Некорректный JSON от ${id}`);
      return;
    }

    if (!validateMessage(message)) {
      console.warn(`Отклонено некорректное сообщение от ${id}`);
      return;
    }

    const target = clients.get(message.to);

    const payload = {
      type: message.type,
      to: message.to,
      from: id,
    };

    if (message.type === 'offer') {
      payload.offer = message.offer;
    }

    if (message.type === 'answer') {
      payload.answer = message.answer;
    }

    if (message.type === 'ice') {
      payload.candidate = message.candidate;
    }

    if (message.type === 'chat') {
      payload.text = message.text;
    }

    sendToClient(target, payload);
  });

  // Отключение пользователя
  ws.on('close', () => {
    clients.delete(id);

    for (const client of clients.values()) {
      sendToClient(client, {
        type: 'peer-disconnected',
        id,
      });
    }

    broadcastUsers();

    console.log(`Пользователь ${id} отключился`);
  });

  ws.on('error', (error) => {
    console.error(`WebSocket error (${id}):`, error.message);
  });
});

wss.on('error', (error) => {
  console.error('WebSocket server error:', error);
});

// Запуск
server.listen(PORT, () => {
  console.log(`Сервер запущен: http://localhost:${PORT}`);
});
