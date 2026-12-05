// services/velocityAuth.js
import axios from "axios";

const BASE_URL = process.env.VELOCITY_BASE_URL;
console.log("VELOCITY_BASE_URL:", process.env.VELOCITY_BASE_URL);
let cachedToken = null;
let tokenExpiresAt = null;

export async function getVelocityToken() {
  // Agar token valid hai (5 min buffer rakhte hain expiry se pehle), wahi use karein
  if (cachedToken && tokenExpiresAt && new Date() < new Date(tokenExpiresAt.getTime() - 5 * 60 * 1000)) {
    return cachedToken;
  }

  const response = await axios.post(`${BASE_URL}/custom/api/v1/auth-token`, {
    username: process.env.VELOCITY_USERNAME,
    password: process.env.VELOCITY_PASSWORD,
  });

  cachedToken = response.data.token;
  tokenExpiresAt = new Date(response.data.expires_at);

  return cachedToken;
}

export async function velocityRequest(method, endpoint, data = null) {
  const token = await getVelocityToken();

  const config = {
    method,
    url: `${BASE_URL}${endpoint}`,
    headers: {
      "Content-Type": "application/json",
      Authorization: token,
    },
    ...(data && { data }),
  };

  const response = await axios(config);
  return response.data;
}