import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react';
import type { CartItem } from './types.js';

interface CartContextValue {
  items: CartItem[];
  add: (sku: string, quantity?: number) => void;
  setQuantity: (sku: string, quantity: number) => void;
  remove: (sku: string) => void;
  clear: () => void;
  count: number;
}

const CartContext = createContext<CartContextValue | null>(null);
const STORAGE_KEY = 'satoshi-store-cart-v1';

export function CartProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<CartItem[]>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw) as CartItem[];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
  }, [items]);

  const value: CartContextValue = {
    items,
    add(sku, quantity = 1) {
      setItems((prev) => {
        const existing = prev.find((item) => item.sku === sku);
        if (existing) {
          return prev.map((item) =>
            item.sku === sku
              ? { ...item, quantity: Math.min(99, item.quantity + quantity) }
              : item,
          );
        }
        return [...prev, { sku, quantity }];
      });
    },
    setQuantity(sku, quantity) {
      setItems((prev) =>
        prev
          .map((item) => (item.sku === sku ? { ...item, quantity } : item))
          .filter((item) => item.quantity > 0),
      );
    },
    remove(sku) {
      setItems((prev) => prev.filter((item) => item.sku !== sku));
    },
    clear() {
      setItems([]);
    },
    count: items.reduce((sum, item) => sum + item.quantity, 0),
  };

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart(): CartContextValue {
  const ctx = useContext(CartContext);
  if (!ctx) {
    throw new Error('useCart requires CartProvider');
  }
  return ctx;
}
