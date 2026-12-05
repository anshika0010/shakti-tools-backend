import Redis from "ioredis";

let client = null;

function getClient() {
  if (!client) {
    client = new Redis(process.env.REDIS_URL, {
      maxRetriesPerRequest: 2,
      enableOfflineQueue: false,
    });
    client.on("connect", () => console.log("[redis] connected"));
    client.on("error", (e) => console.error("[redis]", e.message));
  }
  return client;
}

export default {
  get: (...a) => getClient().get(...a),
  set: (...a) => getClient().set(...a),
  del: (...a) => getClient().del(...a),
  incr: (...a) => getClient().incr(...a),
  ping: (...a) => getClient().ping(...a),
  call: (...a) => getClient().call(...a),
};