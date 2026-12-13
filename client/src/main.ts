import { mount } from 'svelte';
import App from './components/App.svelte';
import './global.css';

mount(App, { target: document.getElementById('app')! });

// The service worker caches the app's files so it opens quickly from the
// home screen. Only in a production build: in development it would serve
// stale files and hide your changes.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js').catch(() => {});
}
