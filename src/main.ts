import { mount } from 'svelte';
import './app.css';
import App from './App.svelte';
import { playApp } from './lib/platform';

// Play app: no prices and no payment links (see platform.ts)
if (playApp) document.documentElement.dataset.play = '1';

async function start() {
  // dev-only demo data (/?demo): removed from production builds by Vite (import.meta.env.DEV is false)
  const demo = new URLSearchParams(location.search).get('demo');
  if (import.meta.env.DEV && demo === 'admin') await (await import('./dev/admin-demo')).startAdminDemo();
  else if (import.meta.env.DEV && demo !== null) await (await import('./dev/demo')).startDemo();
  const target = document.getElementById('app') as HTMLElement;
  target.innerHTML = '';
  mount(App, { target });
}
void start();
