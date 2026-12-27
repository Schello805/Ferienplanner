import { LegalPage } from './LegalPage.jsx';

export const ImprintPage = () => {
  return (
    <LegalPage
      title="Impressum"
      description="Impressum und Kontaktangaben zu Mein Ferienplaner."
      path="/impressum"
    >
      <div className="space-y-4">
        <div>
          <div className="font-extrabold">Angaben gemäß § 5 DDG</div>
          <div className="mt-2 space-y-1">
            <div>Mein Ferienplaner</div>
            <div>Betreiber: Michael Schellenberger</div>
            <div>Adresse: Ziegeleistraße 32</div>
            <div>PLZ Ort: 91572 Bechhofen</div>
            <div>Land: Deutschland</div>
          </div>
        </div>

        <div>
          <div className="font-extrabold">Kontakt</div>
          <div className="mt-2 space-y-1">
            <div>E-Mail: info@schellenberger.biz</div>
            <div>Kontaktformular: direkt über den Feedback-Button in der Webapp</div>
          </div>
        </div>

        <div>
          <div className="font-extrabold">Haftungsausschluss</div>
          <div className="mt-2 space-y-2">
            <div>
              Trotz sorgfältiger inhaltlicher Kontrolle übernehme ich keine Haftung für die Inhalte externer Links.
              Für den Inhalt der verlinkten Seiten sind ausschließlich deren Betreiber verantwortlich.
            </div>
          </div>
        </div>
      </div>
    </LegalPage>
  );
};
