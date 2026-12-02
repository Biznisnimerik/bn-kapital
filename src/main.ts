import { mount } from 'svelte';
import './app.css';
import App from './App.svelte';

async function start() {
  // dev-only demo data (/?demo): removed from production builds by Vite (import.meta.env.DEV is false)
  if (import.meta.env.DEV && new URLSearchParams(location.search).has('demo')) await (await import('./dev/demo')).startDemo();
  const target = document.getElementById('app') as HTMLElement;
  target.innerHTML = '';
  mount(App, { target });
}
void start();
