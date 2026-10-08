export interface RunoutViewProps {
  hasNextSide: boolean;
  onFlip: () => void;
  onEject: () => void;
}

/** The side has ended and the player is paused. Nothing plays until the listener acts. */
export function RunoutView({ hasNextSide, onFlip, onEject }: RunoutViewProps) {
  return (
    <>
      <p role="status">Nothing more will play until you act.</p>
      {hasNextSide ? (
        <button type="button" className="turntable__action" onClick={onFlip}>
          Flip the record
        </button>
      ) : (
        <p>That was the last side.</p>
      )}
      <button type="button" className="turntable__action" onClick={onEject}>
        Put back in the sleeve
      </button>
    </>
  );
}
