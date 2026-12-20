
import test from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';

const WS_URL = 'ws://localhost:8080';

function connectClient() {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(WS_URL);

    ws.once('open', () => {
      ws.once('message', (data) => {
        const message = JSON.parse(data.toString());

        if (message.type === 'welcome') {
          resolve({
            ws,
            id: message.id,
          });
        }
      });
      
      ws.once('error', reject);
    });

    ws.once('error', reject);
  });
}

function waitForMessage(ws, expectedType, timeout = 3000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error(`Сообщение ${expectedType} не получено`));
    }, timeout);

    function cleanup() {
      clearTimeout(timer);
      ws.off('message', handler);
    }

    function handler(data) {
      let message;

      try {
        message = JSON.parse(data.toString());
      } catch {
        return;
      }

      if (message.type === expectedType) {
        cleanup();
        resolve(message);
      }
    }

    ws.on('message', handler);
  });
}

function sendMessage(ws, message) {
  ws.send(JSON.stringify(message));
}

async function closeClient(client) {
  if (!client || client.ws.readyState === WebSocket.CLOSED) {
    return;
  }

  await new Promise(resolve => {
    client.ws.once('close', resolve);
    client.ws.close();
  });
}

test('Сервер пересылает Offer целевому пользователю', async () => {
  let client1;
  let client2;

  try {
    client1 = await connectClient();
    client2 = await connectClient();

    const offer = {
      type: 'offer',
      sdp: 'test-sdp',
    };

    const received = waitForMessage(client2.ws, 'offer');

    sendMessage(client1.ws, {
      type: 'offer',
      to: client2.id,
      offer,
    });

    const message = await received;

    assert.equal(message.from, client1.id);
    assert.deepEqual(message.offer, offer);
  } finally {
    await closeClient(client1);
    await closeClient(client2);
  }
});

test('Сервер пересылает Answer целевому пользователю', async () => {
  let client1;
  let client2;

  try {
    client1 = await connectClient();
    client2 = await connectClient();

    const answer = {
      type: 'answer',
      sdp: 'test-answer',
    };

    const received = waitForMessage(client1.ws, 'answer');

    sendMessage(client2.ws, {
      type: 'answer',
      to: client1.id,
      answer,
    });

    const message = await received;

    assert.equal(message.from, client2.id);
    assert.deepEqual(message.answer, answer);
  } finally {
    await closeClient(client1);
    await closeClient(client2);
  }
});

test('Сервер пересылает Relay-сообщения', async () => {
  let client1;
  let client2;

  try {
    client1 = await connectClient();
    client2 = await connectClient();

    const text = 'Привет! Проверка Relay.';

    const received = waitForMessage(client2.ws, 'chat');

    sendMessage(client1.ws, {
      type: 'chat',
      to: client2.id,
      text,
    });

    const message = await received;

    assert.equal(message.from, client1.id);
    assert.equal(message.text, text);
  } finally {
    await closeClient(client1);
    await closeClient(client2);
  }
});

test('Сервер отклоняет некорректные сообщения', async () => {
  let client1;
  let client2;

  try {
    client1 = await connectClient();
    client2 = await connectClient();

    let receivedUnexpectedMessage = false;

    const handler = (data) => {
      const message = JSON.parse(data.toString());

      if (message.type === 'chat') {
        receivedUnexpectedMessage = true;
      }
    };

    client2.ws.on('message', handler);

    sendMessage(client1.ws, {
      type: 'chat',
      to: client2.id,
      text: 12345,
    });

    await new Promise(resolve => setTimeout(resolve, 300));

    client2.ws.off('message', handler);

    assert.equal(receivedUnexpectedMessage, false);
    assert.equal(client1.ws.readyState, WebSocket.OPEN);
    assert.equal(client2.ws.readyState, WebSocket.OPEN);
  } finally {
    await closeClient(client1);
    await closeClient(client2);
  }
});
