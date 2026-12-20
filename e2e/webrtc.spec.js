
import { test, expect } from '@playwright/test';

test('Два клиента устанавливают P2P-соединение и обмениваются сообщениями', async ({ browser }) => {
    // Создаём два независимых браузерных клиента
    const contextA = await browser.newContext();
    const contextB = await browser.newContext();

    const pageA = await contextA.newPage();
    const pageB = await contextB.newPage();

    // Перехватываем исходящие WebSocket-сообщения клиента A
    await pageA.addInitScript(() => {
        window.__wsSentMessages = [];

        const originalSend = WebSocket.prototype.send;

        WebSocket.prototype.send = function (data) {
            try {
                const message = JSON.parse(data);
                window.__wsSentMessages.push(message);
            } catch {
                // Не JSON-сообщение — пропускаем
            }

            return originalSend.call(this, data);
        };
    });

    // Перехватываем исходящие WebSocket-сообщения клиента B
    await pageB.addInitScript(() => {
        window.__wsSentMessages = [];

        const originalSend = WebSocket.prototype.send;

        WebSocket.prototype.send = function (data) {
            try {
                const message = JSON.parse(data);
                window.__wsSentMessages.push(message);
            } catch {
                // Не JSON-сообщение — пропускаем
            }

            return originalSend.call(this, data);
        };
    });

    try {
        // Открываем приложение
        await pageA.goto('/');
        await pageB.goto('/');

        // Получаем ID пользователей
        const idAElement = pageA.locator('#myId');
        const idBElement = pageB.locator('#myId');

        await expect(idAElement).not.toBeEmpty();
        await expect(idBElement).not.toBeEmpty();

        const idA = (await idAElement.textContent()).trim();
        const idB = (await idBElement.textContent()).trim();

        expect(idA).not.toBe(idB);

        // Клиент A подключается к клиенту B
        await pageA.locator('#peerId').fill(idB);
        await pageA.locator('#connectBtn').click();

        // Ожидаем установления P2P
        await expect(pageA.locator('#status'))
            .toHaveText('P2P соединение установлено', {
                timeout: 40000,
            });

        await expect(pageB.locator('#status'))
            .toHaveText('P2P соединение установлено', {
                timeout: 40000,
            });

        // Проверяем отправку сообщения от A к B
        const messageA = 'Hello from client A';

        await pageA.locator('#msgInput').fill(messageA);
        await pageA.locator('#sendBtn').click();

        await expect(pageB.locator('#messages'))
            .toContainText(`Собеседник: ${messageA}`);

        // Проверяем отправку сообщения от B к A
        const messageB = 'Hello from client B';

        await pageB.locator('#msgInput').fill(messageB);
        await pageB.locator('#sendBtn').click();

        await expect(pageA.locator('#messages'))
            .toContainText(`Собеседник: ${messageB}`);

        // Проверяем, что чат не использовал WebSocket Relay
        const wsMessagesA = await pageA.evaluate(() =>
            window.__wsSentMessages.filter(message => message.type === 'chat')
        );

        const wsMessagesB = await pageB.evaluate(() =>
            window.__wsSentMessages.filter(message => message.type === 'chat')
        );

        expect(wsMessagesA).toHaveLength(0);
        expect(wsMessagesB).toHaveLength(0);

    } finally {
        await contextA.close();
        await contextB.close();
    }
});


test('При закрытом P2P-канале сообщения передаются через Relay', async ({ browser }) => {
    const contextA = await browser.newContext();
    const contextB = await browser.newContext();

    const pageA = await contextA.newPage();
    const pageB = await contextB.newPage();

    try {
        // Открываем приложение в тестовом режиме
        await pageA.goto('/?testMode=1');
        await pageB.goto('/?testMode=1');

        const idA = (await pageA.locator('#myId').textContent()).trim();
        const idB = (await pageB.locator('#myId').textContent()).trim();

        // Подключаем A к B
        await pageA.locator('#peerId').fill(idB);
        await pageA.locator('#connectBtn').click();

        // Ждём установления P2P
        await expect(pageA.locator('#status'))
            .toHaveText('P2P соединение установлено', {
                timeout: 40000,
            });

        await expect(pageB.locator('#status'))
            .toHaveText('P2P соединение установлено', {
                timeout: 40000,
            });

        // Закрываем только DataChannel клиента A
        await pageA.evaluate(() => {
            window.__testHooks.closeDataChannel();
        });

        // Отправляем сообщение
        const relayMessage = 'Проверка резервного Relay-канала';

        await pageA.locator('#msgInput').fill(relayMessage);
        await pageA.locator('#sendBtn').click();

        // Проверяем получение сообщения через Relay
        await expect(pageB.locator('#messages'))
            .toContainText(`Собеседник: ${relayMessage}`, {
                timeout: 5000,
            });

        // Проверяем, что отправитель указал использование сервера
        await expect(pageA.locator('#messages'))
            .toContainText(`${relayMessage} (через сервер)`);

    } finally {
        await contextA.close();
        await contextB.close();
    }
});


test('Клиент получает уведомление об отключении собеседника', async ({ browser }) => {
    const contextA = await browser.newContext();
    const contextB = await browser.newContext();

    const pageA = await contextA.newPage();
    const pageB = await contextB.newPage();

    try {
        await pageA.goto('/');
        await pageB.goto('/');

        const idB = (await pageB.locator('#myId').textContent()).trim();

        await pageA.locator('#peerId').fill(idB);
        await pageA.locator('#connectBtn').click();

        // Дожидаемся P2P-соединения
        await expect(pageA.locator('#status'))
            .toHaveText('P2P соединение установлено', {
                timeout: 40000,
            });

        await expect(pageB.locator('#status'))
            .toHaveText('P2P соединение установлено', {
                timeout: 40000,
            });

        // Закрываем вкладку собеседника
        await contextB.close();

        // Проверяем уведомление об отключении
        await expect(pageA.locator('#status'))
            .toHaveText('Собеседник отключился', {
                timeout: 5000,
            });

    } finally {
        await contextA.close();
        await contextB.close();
    }
});
