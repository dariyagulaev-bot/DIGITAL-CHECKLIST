import { lanAddresses, listen, PORT } from './node';
/** הרצה עצמאית של שרת הסנכרון (למשל על מחשב שתמיד דלוק): node dist-electron/server.cjs [תיקייה] */
const dir = process.argv[2] ?? './hozit-sync-data';
listen(dir, +(process.env.PORT ?? PORT), process.env.SETUP_CODE ?? '').then(s => console.log(`Hozit sync server on port ${s.port}: ${lanAddresses().map(a => `http://${a}:${s.port}`).join('  ')}`));
