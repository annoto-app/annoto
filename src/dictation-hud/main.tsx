import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '../styles/annoto/styles.css';
import '../styles/app.css';
import '../styles/recording.css';
import { Hud } from './Hud';

createRoot(document.getElementById('root')!).render(<StrictMode><Hud /></StrictMode>);
