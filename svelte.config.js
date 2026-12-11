import { vitePreprocess } from '@sveltejs/vite-plugin-svelte';
// under Vitest the CSS preprocess step crashes on components with a <style> block (plain CSS needs no preprocessing anyway)
export default { preprocess: vitePreprocess({ style: !process.env.VITEST }) };
