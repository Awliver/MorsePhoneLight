import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'io.morselight.app',
  appName: '摩斯手电筒',
  webDir: 'dist',
  backgroundColor: '#0B0F14',
  android: {
    backgroundColor: '#0B0F14',
    allowMixedContent: false,
    captureInput: true,
    webContentsDebuggingEnabled: false,
  },
  ios: {
    backgroundColor: '#0B0F14',
    contentInset: 'always',
  },
};

export default config;
