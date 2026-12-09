import { useReveal } from '@/shared/hooks/useReveal'
import { useI18n } from '@/shared/i18n/I18nContext'
import CardStory from './components/CardStory/CardStory'
import Cta from './components/Cta/Cta'
import Footer from './components/Footer/Footer'
import Pipeline from './components/Pipeline/Pipeline'
import Principles from './components/Principles/Principles'
import Scenarios from './components/Scenarios/Scenarios'
import styles from './HomePage.module.css'

const HomePage = () => {
  const { lang } = useI18n()
  useReveal(lang)

  return (
    <div className={styles.home}>
      <CardStory />
      <Scenarios />
      <Pipeline />
      <Principles />
      <Cta />
      <Footer />
    </div>
  )
}

export default HomePage
