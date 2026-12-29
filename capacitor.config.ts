const config = {
  appId: 'com.torotot.simulator',
  appName: 'Torotot Simulator',
  webDir: 'dist',
  bundledWebRuntime: false,
  backgroundColor: '#f0f2f6',
  android: {
    allowMixedContent: false,
    captureInput: true,
    webContentsDebuggingEnabled: false,
  },
  plugins: {
    SplashScreen: {
      launchShowDuration: 1200,
      backgroundColor: '#f0f2f6',
      showSpinner: false,
    },
    StatusBar: {
      style: 'LIGHT',
      overlaysWebView: true,
    },
  },
};

export default config;
