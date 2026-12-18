import { CaretDown } from "@phosphor-icons/react/dist/ssr/CaretDown";

/**
 * Renders the Official Product Naming Glossary as a 4-column table on desktop
 * and compact collapsible cards on mobile viewports (<= 768px).
 */
export function ProductGlossary({ terms = [] }) {
  return (
    <>
      <div className="product-table-wrapper">
        <table className="bubble-table">
          <thead>
            <tr>
              <th>Abbreviation</th>
              <th>Official Program Name</th>
              <th>Definition &amp; Value</th>
              <th>Copywriting Rules</th>
            </tr>
          </thead>
          <tbody>
            {terms.map((prod) => (
              <tr key={prod.code}>
                <td>
                  <span className={`product-code-pill ${prod.code.toLowerCase()}`}>{prod.code}</span>
                </td>
                <td>
                  <strong>{prod.name}</strong>
                </td>
                <td>{prod.definition}</td>
                <td>
                  <span className="product-rule-text">{prod.rule}</span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="product-cards-list">
        {terms.map((prod) => (
          <article key={prod.code} className="product-glossary-card">
            <div className="product-glossary-card-header">
              <span className="product-glossary-abbr">{prod.code}</span>
              <h3 className="product-glossary-card-title">{prod.name}</h3>
            </div>

            <p className="product-glossary-card-definition">{prod.definition}</p>

            <details className="product-glossary-disclosure">
              <summary
                className="product-glossary-disclosure-summary"
                aria-label={`Copywriting Rules for ${prod.name}`}
              >
                <span>Copywriting Rules</span>
                <CaretDown
                  size={14}
                  weight="bold"
                  aria-hidden="true"
                  className="product-glossary-disclosure-chevron"
                />
              </summary>
              <div className="product-glossary-disclosure-body">
                <p className="product-rule-text">{prod.rule}</p>
              </div>
            </details>
          </article>
        ))}
      </div>
    </>
  );
}
