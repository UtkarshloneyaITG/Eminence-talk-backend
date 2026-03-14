import 'dotenv/config';
import http from 'http';
import { Server } from 'socket.io';
import app from './src/app.js';
import connectDB from './src/config/db.js';
import initSocketServer from './src/socket/index.js';

const PORT = process.env.PORT || 5000;

const server = http.createServer(app);

const io = new Server(server, {
  cors: {
    origin: [
      'http://localhost:5173',
      'http://192.168.11.7:5173',
      'https://eminence-talk-frontend.vercel.app',
    ],
    methods: ['GET', 'POST'],
    credentials: true,
  },
  pingTimeout: 60000,
  pingInterval: 25000,
});

const boot = async () => {
  await connectDB();
  initSocketServer(io);
};

boot().then(() => {
  if (!process.env.VERCEL) {
    server.listen(PORT, () => {
      console.log(`🚀 Eminence-Talk running on port ${PORT} [${process.env.NODE_ENV}]`);
    });
    process.on('SIGTERM', () => server.close(() => process.exit(0)));
  }
});

export default app;
