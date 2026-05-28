# React + Vite Project Setup

## ✅ Installation Complete

Your new React project has been created with the following tech stack:

### Core
- **Vite** - Fast build tool and dev server
- **React 18** - UI library

### Styling & UI
- **Tailwind CSS** - Utility-first CSS framework
- **Radix UI** - Headless UI components library
- **clsx & tailwind-merge** - Class name utilities for shadcn/ui

### State Management
- **Zustand** - Lightweight state management

### Visualization & Maps
- **Recharts** - React charts library (used instead of Tremor for Node 18 compatibility)
- **Mapbox GL JS** - Interactive maps
- **deck.gl** - WebGL-powered visualizations

## 🚀 Getting Started

1. **Start development server:**
   ```bash
   npm run dev
   ```
   Server will run at http://localhost:5173

2. **Build for production:**
   ```bash
   npm run build
   ```

3. **Preview production build:**
   ```bash
   npm run preview
   ```

## 📁 Project Structure

```
src/
├── App.jsx          # Main App component
├── App.css          # Tailwind styles
├── main.jsx         # Entry point
└── index.css        # Global styles with Tailwind directives
```

## 🎨 Example: Using Zustand for State Management

Create a file `src/store.js`:

```javascript
import { create } from 'zustand';

export const useStore = create((set) => ({
  count: 0,
  increment: () => set((state) => ({ count: state.count + 1 })),
  decrement: () => set((state) => ({ count: state.count - 1 })),
}));
```

Use in your component:

```javascript
import { useStore } from './store';

function Counter() {
  const { count, increment, decrement } = useStore();
  
  return (
    <div className="flex gap-4">
      <button onClick={decrement} className="px-4 py-2 bg-red-500 text-white rounded">
        -
      </button>
      <span className="text-2xl">{count}</span>
      <button onClick={increment} className="px-4 py-2 bg-green-500 text-white rounded">
        +
      </button>
    </div>
  );
}
```

## 📊 Example: Using Recharts

```javascript
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip } from 'recharts';

const data = [
  { name: 'Jan', value: 400 },
  { name: 'Feb', value: 300 },
  { name: 'Mar', value: 200 },
];

export function Chart() {
  return (
    <LineChart width={800} height={300} data={data}>
      <CartesianGrid />
      <XAxis dataKey="name" />
      <YAxis />
      <Tooltip />
      <Line type="monotone" dataKey="value" stroke="#8884d8" />
    </LineChart>
  );
}
```

## 🗺️ Example: Using Mapbox GL JS

```javascript
import { useEffect, useRef } from 'react';
import mapboxgl from 'mapbox-gl';
import 'mapbox-gl/dist/mapbox-gl.css';

export function MapComponent() {
  const mapContainer = useRef(null);
  
  useEffect(() => {
    // Set your Mapbox access token
    mapboxgl.accessToken = 'YOUR_MAPBOX_TOKEN';
    
    const map = new mapboxgl.Map({
      container: mapContainer.current,
      style: 'mapbox://styles/mapbox/streets-v12',
      center: [-74.5, 40],
      zoom: 9,
    });
    
    return () => map.remove();
  }, []);
  
  return <div ref={mapContainer} style={{ width: '100%', height: '500px' }} />;
}
```

## 🛠️ Adding shadcn/ui Components

You can manually add shadcn/ui components by:

1. Create a `components/ui/` folder
2. Copy components from https://ui.shadcn.com/

Example `components/ui/button.jsx`:

```javascript
import * as React from "react"
import { Slot } from "@radix-ui/react-slot"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "@/lib/utils"

const buttonVariants = cva(
  "inline-flex items-center justify-center whitespace-nowrap rounded-md text-sm font-medium ring-offset-background transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50",
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground hover:bg-primary/90",
        destructive: "bg-destructive text-destructive-foreground hover:bg-destructive/90",
        outline: "border border-input bg-background hover:bg-accent hover:text-accent-foreground",
        secondary: "bg-secondary text-secondary-foreground hover:bg-secondary/80",
        ghost: "hover:bg-accent hover:text-accent-foreground",
        link: "text-primary underline-offset-4 hover:underline",
      },
      size: {
        default: "h-10 px-4 py-2",
        sm: "h-9 rounded-md px-3",
        lg: "h-11 rounded-md px-8",
        icon: "h-10 w-10",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

const Button = React.forwardRef(({ className, variant, size, asChild = false, ...props }, ref) => {
  const Comp = asChild ? Slot : "button"
  return (
    <Comp
      className={cn(buttonVariants({ variant, size, className }))}
      ref={ref}
      {...props}
    />
  )
})
Button.displayName = "Button"

export { Button, buttonVariants }
```

Create `lib/utils.js`:

```javascript
import { clsx } from "clsx"
import { twMerge } from "tailwind-merge"

export function cn(...inputs) {
  return twMerge(clsx(inputs))
}
```

## 📝 Notes

- **Node.js compatibility**: Project uses older Vite and package versions for Node 18.20.8 compatibility
- **Mapbox**: Remember to set your access token before using Mapbox components
- **deck.gl**: Great for large-scale geospatial visualizations
- **Tailwind CSS**: All styling is configured in `tailwind.config.js`

## 🔧 Available Scripts

- `npm run dev` - Start development server
- `npm run build` - Build for production
- `npm run preview` - Preview production build locally
- `npm run lint` - Run ESLint (if configured)

## 📚 Resources

- [Vite Docs](https://vitejs.dev/)
- [React Docs](https://react.dev/)
- [Tailwind CSS](https://tailwindcss.com/)
- [Zustand](https://zustand-demo.vercel.app/)
- [Recharts](https://recharts.org/)
- [Mapbox GL JS](https://docs.mapbox.com/mapbox-gl-js/)
- [deck.gl](https://deck.gl/)
