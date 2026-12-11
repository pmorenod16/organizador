import { test, expect } from "vitest";
import { generateKeyPair, exportPKCS8 } from "jose";
import { reloj } from "../src/push.js";

test("manda el aviso a los demás dispositivos y no al que lo origina", async () => {
  const { privateKey } = await generateKeyPair("RS256", { extractable: true });
  const env = { FIREBASE_SERVICE_ACCOUNT: JSON.stringify({ project_id: "p", client_email: "sa@p", private_key: await exportPKCS8(privateKey) }) };
  const llamadas = [];
  const fetchFn = async (url, o = {}) => {
    llamadas.push([url, o]);
    if (url.includes("oauth2")) return new Response(JSON.stringify({ access_token: "T", expires_in: 3600 }));
    if (url.includes("tasca_dispositivos")) return new Response(JSON.stringify({ documents: [
      { name: "a", fields: { token: { stringValue: "tokA" }, disp: { stringValue: "pc" } } },
      { name: "b", fields: { token: { stringValue: "tokB" }, disp: { stringValue: "movil" } } },
    ] }));
    return new Response("{}");
  };
  let res;
  await reloj(null, { hasta: 123, apps: ["com.instagram.android", "mal;app"], origen: "pc" }, env, "U", { json: d => (res = d), fetchFn });
  const envios = llamadas.filter(([u]) => u.includes("messages:send")).map(([, o]) => JSON.parse(o.body).message);
  expect(envios.length).toBe(1);
  expect(envios[0].token).toBe("tokB");
  expect(envios[0].data.apps).toBe("com.instagram.android");
  expect(envios[0].data.hasta).toBe("123");
  expect(res.enviados).toBe(1);
});
