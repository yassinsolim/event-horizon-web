import './style.css';
import { App } from './app';

declare global {
  interface Window {
    eventHorizon?: App;
  }
}

try {
  window.eventHorizon = new App();
} catch (error) {
  const message = document.getElementById('message')!;
  message.textContent = 'This page needs WebGL2, which this browser or graphics card does not offer.';
  console.warn(error);
}
