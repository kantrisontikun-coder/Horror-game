import './styles/main.css';
import { GameEngine } from './core/GameEngine';

window.addEventListener('DOMContentLoaded', () => {
  const canvas = document.getElementById('renderCanvas') as HTMLCanvasElement | null;
  if (!canvas) {
    throw new Error('Missing #renderCanvas element.');
  }
  new GameEngine(canvas);
});
