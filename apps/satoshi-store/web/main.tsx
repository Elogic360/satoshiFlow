import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { App } from './App.js';
import { CartProvider } from './cart.js';
import './styles.css';

const root = document.getElementById('root');
if (!root) {
  throw new Error('#root missing');
}

createRoot(root).render(
  <StrictMode>
    <BrowserRouter>
      <CartProvider>
        <App />
      </CartProvider>
    </BrowserRouter>
  </StrictMode>,
);
