import React from 'react'
import ReactDOM from 'react-dom/client'
import { DesignSystemProvider, ToastProvider } from 'prism'
import 'prism/styles.css'
import './styles/lab.css'
import { App } from './App'

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    {/* tema fixo escuro, como o site */}
    <DesignSystemProvider theme="dark">
      <ToastProvider>
        <App />
      </ToastProvider>
    </DesignSystemProvider>
  </React.StrictMode>,
)
