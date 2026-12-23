import { useState } from 'react'
import './App.css'
import AuditForm from './components/AuditForm'
import { AuditResult } from './types/audit'

function App() {
  const [auditResult, setAuditResult] = useState<AuditResult | null>(null)

  return (
    <div className="App">
      <nav className="site-nav" aria-label="Primary navigation">
        <a className="brand" href="https://devcabin.com">DEVCABIN</a>
        <div className="nav-links">
          <a href="https://devcabin.com">HOME</a>
          <a href="https://devcabin.com/consulting">CONSULTING</a>
          <a className="active" href="https://devcabin.com/seo">SEO</a>
          <a href="https://devcabin.com/research">RESEARCH</a>
          <a href="https://devcabin.com/games">GAMES</a>
          <a href="https://www.devcabin.com/#contact">CONTACT</a>
        </div>
      </nav>

      <header className="hero">
        <div className="hero-copy">
          <p className="eyebrow">DEVCABIN TOOL</p>
          <h1>PAGE SEO<br />AUDITOR<span>.</span></h1>
          <p className="hero-description">Enter any public URL to see its SEO analysis.</p>
        </div>
      </header>
      
      <main>
        <AuditForm onAuditComplete={setAuditResult} />
        
        {auditResult && (
          <div className="audit-processed">
            <h2>Analysis Complete</h2>
            <p>Results based on the initial HTML response</p>
          </div>
        )}
      </main>
      
      <footer>
        <div className="footer-rule" />
        <p className="footer-heading">WHAT CAN I <span>DO FOR YOU?</span></p>
        <p className="need-help">
          Need help fixing this? <a href="https://www.devcabin.com/seo#audit" target="_blank" rel="noopener noreferrer">Talk to DevCabin</a>
        </p>
      </footer>
    </div>
  )
}

export default App
