/**
 * One command for development:  npm run dev
 * Starts Redis (if it isn't already running locally) and then the API in watch mode.
 * Ctrl+C stops the API and the Redis instance this script started.
 */
require('dotenv/config');
const net = require('net');
const { spawn } = require('child_process');

const host = process.env.REDIS_HOST || 'localhost';
const port = Number(process.env.REDIS_PORT || 6379);
const isLocal = ['localhost', '127.0.0.1', '::1'].includes(host);

/** true when something answers the Redis protocol on host:port. */
function redisAnswers() {
  return new Promise((resolve) => {
    const socket = net.connect({ host, port });
    const done = (ok) => {
      socket.destroy();
      resolve(ok);
    };
    socket.setTimeout(800, () => done(false));
    socket.on('error', () => done(false));
    socket.on('connect', () => socket.write('PING\r\n'));
    // "+PONG" (open) or "-NOAUTH ..." (needs a password) both mean Redis is up.
    socket.on('data', (data) => done(/^[+-]/.test(data.toString())));
  });
}

async function waitForRedis(seconds) {
  for (let i = 0; i < seconds * 4; i++) {
    if (await redisAnswers()) return true;
    await new Promise((r) => setTimeout(r, 250));
  }
  return false;
}

let redis = null;
let api = null;
let stopping = false;

function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  if (api && !api.killed) api.kill('SIGINT');
  if (redis && !redis.killed) redis.kill('SIGTERM');
  setTimeout(() => process.exit(code), 400);
}

async function main() {
  if (await redisAnswers()) {
    console.log(`✅ Redis شغّال أصلاً على ${host}:${port}`);
  } else if (!isLocal) {
    console.error(`❌ Redis على ${host}:${port} لا يرد، وهو ليس جهازاً محلياً فلن أشغّله.`);
    process.exit(1);
  } else {
    console.log(`▶ تشغيل Redis على المنفذ ${port} ...`);
    redis = spawn('redis-server', ['--port', String(port), '--save', '', '--appendonly', 'no'], {
      stdio: 'ignore',
    });
    redis.on('error', (error) => {
      if (error.code === 'ENOENT') {
        console.error('❌ redis-server غير مثبّت. ثبّتيه أولاً:  brew install redis');
      } else {
        console.error('❌ تعذر تشغيل Redis:', error.message);
      }
      process.exit(1);
    });
    redis.on('exit', (code) => {
      if (!stopping) {
        console.error(`❌ توقف Redis (code ${code})`);
        stop(1);
      }
    });
    if (!(await waitForRedis(10))) {
      console.error('❌ Redis لم يجهز خلال 10 ثوانٍ');
      stop(1);
      return;
    }
    console.log('✅ Redis جاهز');
  }

  api = spawn('npm', ['run', 'start:dev'], { stdio: 'inherit', shell: process.platform === 'win32' });
  api.on('exit', (code) => stop(code ?? 0));
}

process.on('SIGINT', () => stop(0));
process.on('SIGTERM', () => stop(0));
main();
