import basicSsl from "@vitejs/plugin-basic-ssl";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

/**
 * PHONE=1 (script `pnpm dev:phone`) : le front écoute sur le réseau local en HTTPS, pour tester
 * depuis un téléphone sur le même Wi-Fi. Le HTTPS est obligatoire pour le micro hors localhost ;
 * le certificat est auto-signé, le navigateur du téléphone demandera de l'accepter une fois.
 */
const phone = process.env.PHONE === "1";

export default defineConfig({
  plugins: phone ? [react(), basicSsl()] : [react()],
  server: {
    port: 5173,
    host: phone ? true : undefined,
    // Le front appelle /trpc sur sa propre origine ; Vite relaie vers l'API. Ainsi, un téléphone
    // n'a besoin d'atteindre que le front, et il n'y a pas de CORS en développement.
    proxy: {
      "/trpc": {
        target: `http://localhost:${process.env.API_PORT ?? 3001}`,
        rewrite: (path) => path.replace(/^\/trpc/, ""),
      },
    },
  },
});
