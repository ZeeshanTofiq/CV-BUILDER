import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { normalizeCV } from "../shared/cv-document.js";
import { CVDocument, DocStyles, PrintFrame } from "./CVDocument.jsx";

export default function PdfRenderPage() {
  const [document, setDocument] = useState(null);
  const [flowSidebar, setFlowSidebar] = useState(false);
  const content = useRef(null);

  useEffect(() => {
    window.renderSavedCv = ({ data, design }) => setDocument({ data: normalizeCV(data), design });
    return () => { delete window.renderSavedCv; };
  }, []);

  useLayoutEffect(() => {
    if (content.current) setFlowSidebar(content.current.offsetHeight > (297 - 26) * (96 / 25.4));
  }, [document]);

  return (
    <>
      <DocStyles />
      {document && (
        <main className="cv-page">
          <PrintFrame>
            <div ref={content} data-cv-ready="">
              <CVDocument data={document.data} design={document.design} flowSidebarInPrint={flowSidebar} />
            </div>
          </PrintFrame>
        </main>
      )}
    </>
  );
}
