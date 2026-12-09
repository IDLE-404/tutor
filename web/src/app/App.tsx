import { RouterProvider } from 'react-router-dom'
import { router } from './router'
import { I18nProvider } from './providers/I18nProvider'

const App = () => {
  return (
    <I18nProvider>
      <RouterProvider router={router} />
    </I18nProvider>
  )
}

export default App
