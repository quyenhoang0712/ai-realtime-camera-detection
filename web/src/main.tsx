import { createRoot } from 'react-dom/client'
const module = location.pathname === '/privacy' ? import('./admin/Privacy') : import('./public')
void module.then(({ default: Page }) => createRoot(document.getElementById('root')!).render(<Page />))
