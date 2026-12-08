import React from 'react';
import GromovNonsqueezingViz from './GromovNonsqueezingViz';
import HamiltonianFlowViz from './HamiltonianFlowViz';
import ContactStructureViz from './ContactStructureViz';
import MomentPolytopeViz from './MomentPolytopeViz';

interface Props {
  vizId: string;
  captionHtml?: string;
}

export default function VizRegistry({ vizId, captionHtml }: Props) {
  let content: React.ReactNode = null;
  switch (vizId) {
    case 'gromov-nonsqueezing':
      content = <GromovNonsqueezingViz />;
      break;
    case 'hamiltonian-flow':
      content = <HamiltonianFlowViz />;
      break;
    case 'contact-structure':
      content = <ContactStructureViz />;
      break;
    case 'moment-polytope':
      content = <MomentPolytopeViz />;
      break;
    default:
      content = (
        <div style={{ padding: '1.5rem', color: 'var(--ink-muted)' }}>
          Interactive visualization <code>{vizId}</code> is not registered yet.
        </div>
      );
  }

  return (
    <figure id={`viz-${vizId}`} className="sg-viz-card">
      {content}
      {captionHtml && (
        <figcaption
          className="sg-viz-caption"
          dangerouslySetInnerHTML={{ __html: captionHtml }}
        />
      )}
    </figure>
  );
}
