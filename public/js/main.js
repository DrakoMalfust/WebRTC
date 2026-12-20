
import { ChatUI } from './ChatUI.js';
import { SignalingClient } from './SignalingClient.js';
import { PeerConnectionManager } from './PeerConnectionManager.js';

const ui = new ChatUI();

const signaling = new SignalingClient(
  `ws://${location.host}`
);

const peer = new PeerConnectionManager({
  onStatus: (status) => ui.setStatus(status),


  onMessage: (text) => {
    ui.addMessage('peer', text);
  },

  onIceCandidate: (peerId, candidate) => {
    signaling.send({
      type: 'ice',
      to: peerId,
      candidate,
    });
    // Интерфейс для автоматизированного тестирования
    if (new URLSearchParams(location.search).has('testMode')) {
      window.__testHooks = {
        closeDataChannel: () => peer.closeDataChannel(),
      };
    }
  },
});

// Подключение WebSocket
signaling.connect();

// Получение собственного ID
signaling.on('welcome', (msg) => {
  ui.setMyId(msg.id);
});

// Список пользователей
signaling.on('users', (msg) => {
  console.log('Online:', msg.users);
});

// Пользователь отключился
signaling.on('peer-disconnected', (msg) => {
  if (peer.peerId === msg.id) {
    peer.close();
    ui.setStatus('Собеседник отключился');
  }

  console.log(`Пользователь ${msg.id} отключился`);
});

// Получение Offer
signaling.on('offer', async (msg) => {
  try {
    const answer = await peer.handleOffer(msg);

    signaling.send({
      type: 'answer',
      to: msg.from,
      answer,
    });
  } catch (error) {
    console.error('Offer error:', error);
    ui.setStatus('Ошибка подключения');
  }
});

// Получение Answer
signaling.on('answer', async (msg) => {
  try {
    await peer.handleAnswer(msg.answer);
  } catch (error) {
    console.error('Answer error:', error);
  }
});

// Получение ICE
signaling.on('ice', async (msg) => {
  try {
    await peer.handleIce(msg.from, msg.candidate);
  } catch (error) {
    console.error('ICE error:', error);
  }
});

// Получение Relay-сообщения
signaling.on('chat', (msg) => {
  ui.addMessage('peer', msg.text);
});

// Подключение к собеседнику
ui.onConnect(async () => {
  const peerId = ui.getPeerId();

  if (!peerId) {
    alert('Введи ID собеседника');
    return;
  }

  const myId = ui.elements.myId.textContent;

  if (peerId === myId) {
    alert('Нельзя подключиться к себе');
    return;
  }

  try {
    const offer = await peer.connect(peerId);

    signaling.send({
      type: 'offer',
      to: peerId,
      offer,
    });
  } catch (error) {
    console.error('Connection error:', error);
    ui.setStatus('Ошибка подключения');
  }
});

// Отправка сообщения
ui.onSend(() => {
  const text = ui.getMessageText();

  if (!text) return;

  // Сначала пробуем P2P
  if (peer.sendMessage(text)) {
    ui.addMessage('me', text);
  }

  // Если P2P недоступен — используем Relay
  else if (peer.peerId) {
    const sent = signaling.send({
      type: 'chat',
      to: peer.peerId,
      text,
    });

    if (sent) {
      ui.addMessage('me', `${text} (через сервер)`);
    }
  } else {
    alert('Сначала подключись к собеседнику');
    return;
  }

  ui.clearMessageInput();
});
