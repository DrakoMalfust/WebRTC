
import test from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';

const BASE_URL = 'http://localhost:8080';
const WS_URL = 'ws://localhost:8080';

// Ожидание изменения количества пользователей
async function waitForUsersCount(expectedCount) {
  const timeout = Date.now() + 5000;

  while (Date.now() < timeout) {
    const response = await fetch(`${BASE_URL}/api/users`);
    const data = await response.json();

    if (data.count === expectedCount) {
      return data;
    }

    await new Promise(resolve => setTimeout(resolve, 100));
  }

  throw new Error(
    `Количество пользователей не стало равным ${expectedCount}`
  );
}

// Создание WebSocket-подключения
function connectWebSocket() {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(WS_URL);

    ws.once('open', () => resolve(ws));
    ws.once('error', reject);
  });
}

// Закрытие WebSocket-подключения
function closeWebSocket(ws) {
  return new Promise(resolve => {
    if (ws.readyState === WebSocket.CLOSED) {
      resolve();
      return;
    }

    ws.once('close', resolve);
    ws.close();
  });
}

// Проверка состояния сервера
test('GET /api/health возвращает состояние сервера', async () => {
  const response = await fetch(`${BASE_URL}/api/health`);
  const data = await response.json();

  assert.equal(response.status, 200);
  assert.equal(data.status, 'ok');
  assert.equal(typeof data.uptime, 'number');
  assert.equal(typeof data.timestamp, 'string');
});

// Проверка списка пользователей
test('GET /api/users возвращает список пользователей', async () => {
  const response = await fetch(`${BASE_URL}/api/users`);
  const data = await response.json();

  assert.equal(response.status, 200);
  assert.equal(typeof data.count, 'number');
  assert.ok(Array.isArray(data.users));
  assert.equal(data.count, data.users.length);
});

// Проверка неизвестного endpoint
test('Неизвестный API endpoint возвращает 404', async () => {
  const response = await fetch(`${BASE_URL}/api/unknown`);
  const data = await response.json();

  assert.equal(response.status, 404);
  assert.equal(data.error, 'API endpoint not found');
});

// Проверка запрещённого HTTP-метода
test('POST /api/health возвращает 405', async () => {
  const response = await fetch(`${BASE_URL}/api/health`, {
    method: 'POST',
  });

  const data = await response.json();

  assert.equal(response.status, 405);
  assert.equal(data.error, 'Method Not Allowed');
});

// Проверка подключения и отключения пользователей
test('WebSocket подключение изменяет список пользователей', async () => {
  const initialResponse = await fetch(`${BASE_URL}/api/users`);
  const initialData = await initialResponse.json();

  const initialCount = initialData.count;

  let client1;
  let client2;

  try {
    client1 = await connectWebSocket();
    client2 = await connectWebSocket();

    const connectedData = await waitForUsersCount(initialCount + 2);

    assert.equal(connectedData.count, initialCount + 2);

    assert.ok(
      connectedData.users.every(user => typeof user.id === 'string')
    );
  } finally {
    if (client1) await closeWebSocket(client1);
    if (client2) await closeWebSocket(client2);
  }

  const disconnectedData = await waitForUsersCount(initialCount);

  assert.equal(disconnectedData.count, initialCount);
});
