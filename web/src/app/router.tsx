import { createBrowserRouter, Navigate } from 'react-router-dom'
import MainLayout from '@/layouts/MainLayout/MainLayout'
import HomePage from '@/pages/home/HomePage'
import TutorPage from '@/pages/tutor/TutorPage'

export const router = createBrowserRouter([
  {
    path: '/',
    element: <MainLayout />,
    children: [{ index: true, element: <HomePage /> }],
  },
  { path: '/tutor', element: <TutorPage /> },
  { path: '*', element: <Navigate to="/" replace /> },
])
