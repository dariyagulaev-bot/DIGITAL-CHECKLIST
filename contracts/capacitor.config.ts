import type { CapacitorConfig } from '@capacitor/cli';
const config: CapacitorConfig = {
  appId: 'app.hozit.contracts', appName: 'חוזית', webDir: 'dist',
  // הסנכרון הביתי עובד ב־http ברשת המקומית; התוכן עצמו מוצפן מקצה לקצה
  android: { backgroundColor: '#10294f', webContentsDebuggingEnabled: process.env.HOZIT_DEBUG === '1' },
  plugins: { LocalNotifications: { smallIcon: 'ic_stat_hozit', iconColor: '#10294f' }, SystemBars: { insetsHandling: 'css' } },
};
export default config;
