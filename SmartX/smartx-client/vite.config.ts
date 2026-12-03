import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";

export default defineConfig(({ mode }) => {
    const env = loadEnv(mode, process.cwd(), "");
    const proxy = {
        "/api": { target: env.SMARTX_API_TARGET || "http://localhost:5048" },
    };
    return { plugins: [react()], server: { proxy }, preview: { proxy } };
});
