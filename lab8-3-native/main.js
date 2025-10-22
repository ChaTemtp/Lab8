const { app, BrowserWindow, ipcMain, dialog, Notification, Menu, Tray, nativeImage } = require('electron');
const path = require('path');
const fs = require('fs').promises;

let mainWindow;
let tray = null;

// ================= CREATE BROWSER WINDOW =================
function createWindow() {
  console.log('🚀 [MAIN] สร้าง window...');

  mainWindow = new BrowserWindow({
    width: 1000,
    height: 700,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      preload: path.join(__dirname, 'preload.js')
    }
  });

  mainWindow.loadFile('index.html');
  mainWindow.webContents.openDevTools();

  console.log('✅ [MAIN] Window พร้อมแล้ว');

  // ================= CREATE SYSTEM TRAY =================
  createTray();

  // ซ่อน window แทนการปิดเมื่อกด X
  mainWindow.on('close', (event) => {
    if (!app.isQuiting) {
      event.preventDefault();
      mainWindow.hide();

      new Notification({
        title: 'Agent Wallboard',
        body: 'แอปยังทำงานอยู่ใน system tray\nคลิกขวาที่ icon เพื่อเปิดเมนู'
      }).show();
    }
  });
}

// ================= FILE SYSTEM APIS =================

// 📂 เปิดไฟล์
ipcMain.handle('open-file', async () => {
  try {
    const result = await dialog.showOpenDialog(mainWindow, {
      properties: ['openFile'],
      filters: [
        { name: 'Text Files', extensions: ['txt', 'json', 'csv'] },
        { name: 'All Files', extensions: ['*'] }
      ]
    });

    if (!result.canceled && result.filePaths[0]) {
      const filePath = result.filePaths[0];
      const content = await fs.readFile(filePath, 'utf8');
      return {
        success: true,
        fileName: path.basename(filePath),
        filePath,
        content,
        size: content.length
      };
    }

    return { success: false, cancelled: true };
  } catch (error) {
    return { success: false, error: error.message };
  }
});

// 💾 บันทึกไฟล์
ipcMain.handle('save-file', async (event, { content, fileName = 'export.txt' }) => {
  try {
    const result = await dialog.showSaveDialog(mainWindow, {
      defaultPath: fileName,
      filters: [
        { name: 'Text Files', extensions: ['txt'] },
        { name: 'CSV Files', extensions: ['csv'] },
        { name: 'JSON Files', extensions: ['json'] }
      ]
    });

    if (!result.canceled && result.filePath) {
      await fs.writeFile(result.filePath, content, 'utf8');
      return {
        success: true,
        fileName: path.basename(result.filePath),
        filePath: result.filePath
      };
    }

    return { success: false, cancelled: true };
  } catch (error) {
    return { success: false, error: error.message };
  }
});

// ================= NOTIFICATION APIS =================

// 🔔 Notification พื้นฐาน
ipcMain.handle('show-notification', (event, { title, body, urgent = false }) => {
  try {
    const iconPath = path.join(__dirname, 'assets', 'notification.png');
    const notification = new Notification({
      title,
      body,
      icon: iconPath,
      urgency: urgent ? 'critical' : 'normal',
      timeoutType: urgent ? 'never' : 'default'
    });

    notification.show();

    notification.on('click', () => {
      mainWindow.show();
      mainWindow.focus();
    });

    return { success: true };
  } catch (error) {
    return { success: false, error: error.message };
  }
});

// 📢 Notification สำหรับ Agent Events
ipcMain.handle('notify-agent-event', (event, { agentName, eventType, details }) => {
  const eventMessages = {
    'login': `🟢 ${agentName} เข้าสู่ระบบแล้ว`,
    'logout': `🔴 ${agentName} ออกจากระบบแล้ว`,
    'status_change': `🔄 ${agentName} เปลี่ยนสถานะเป็น ${details.newStatus}`,
    'call_received': `📞 ${agentName} รับสายใหม่`,
    'call_ended': `📞 ${agentName} จบการโทร (${details.duration} วินาที)`
  };

  const notification = new Notification({
    title: 'Agent Wallboard Update',
    body: eventMessages[eventType] || `📊 ${agentName}: ${eventType}`,
    icon: path.join(__dirname, 'assets', 'notification.png')
  });

  notification.show();

  notification.on('click', () => {
    mainWindow.show();
    mainWindow.focus();
  });

  return { success: true };
});

// ================= SYSTEM TRAY =================
function createTray() {
  try {
    let trayIcon;
    try {
      trayIcon = nativeImage.createFromPath(path.join(__dirname, 'assets', 'icon.png'));
      if (trayIcon.isEmpty()) throw new Error('Icon file not found');
    } catch {
      trayIcon = nativeImage.createEmpty();
    }

    if (process.platform === 'darwin') {
      trayIcon = trayIcon.resize({ width: 16, height: 16 });
      trayIcon.setTemplateImage(true);
    }

    tray = new Tray(trayIcon);

    const contextMenu = Menu.buildFromTemplate([
      {
        label: '📊 แสดง Wallboard',
        click: () => { mainWindow.show(); mainWindow.focus(); }
      },
      {
        label: '🔄 เปลี่ยนสถานะ',
        submenu: [
          { label: '🟢 Available', click: () => changeAgentStatusFromTray('Available') },
          { label: '🔴 Busy', click: () => changeAgentStatusFromTray('Busy') },
          { label: '🟡 Break', click: () => changeAgentStatusFromTray('Break') }
        ]
      },
      { type: 'separator' },
      { label: '⚙️ ตั้งค่า', click: () => { console.log('⚙️ เปิดตั้งค่า'); } },
      { label: '❌ ออกจากโปรแกรม', click: () => { app.quit(); } }
    ]);

    tray.setContextMenu(contextMenu);
    tray.setToolTip('Agent Wallboard - Desktop App');

    tray.on('click', () => {
      if (mainWindow.isVisible()) mainWindow.hide();
      else { mainWindow.show(); mainWindow.focus(); }
    });
  } catch (error) {
    console.error('❌ Error สร้าง tray:', error);
  }
}

function changeAgentStatusFromTray(status) {
  mainWindow.webContents.send('status-changed-from-tray', {
    newStatus: status,
    timestamp: new Date().toISOString()
  });

  new Notification({
    title: 'สถานะเปลี่ยนแล้ว',
    body: `เปลี่ยนสถานะเป็น ${status} แล้ว`,
    icon: path.join(__dirname, 'assets', 'notification.png')
  }).show();
}

// ================= IPC EVENTS =================
ipcMain.on('hide-to-tray', () => {
  if (mainWindow) mainWindow.hide();
});

ipcMain.on('show-app', () => {
  if (mainWindow) { mainWindow.show(); mainWindow.focus(); }
});

// ================= APP EVENTS =================
app.whenReady().then(() => {
  createWindow();

  app.on('activate', () => {
    if (mainWindow === null) createWindow();
    else mainWindow.show();
  });
});

app.on('window-all-closed', () => { /* ไม่ quit เพื่อให้ tray ทำงานต่อ */ });
app.on('before-quit', () => { app.isQuiting = true; });
