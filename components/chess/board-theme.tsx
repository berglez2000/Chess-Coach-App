import Image from "next/image";

export const boardTheme = {
  boardImage: "/images/200.png",
  lastMoveFrom: "rgba(246, 214, 74, 0.42)",
  lastMoveTo: "rgba(246, 214, 74, 0.58)",
  /* The board's light wood, behind captured pieces: black pieces vanish on the dark page. */
  capturedTray: "#c3a36e",
  lightNotation: "#654427",
  darkNotation: "#fff1d2",
  moveHint: "radial-gradient(circle, rgba(0, 0, 0, 0.18) 22%, transparent 23%)",
  captureHint: "radial-gradient(circle, transparent 78%, rgba(0, 0, 0, 0.18) 79%, rgba(0, 0, 0, 0.18) 92%, transparent 93%)",
  /* A reviewed move tints its two squares in the colour of its mark. */
  markTint: {
    best: "rgba(129, 182, 76, 0.6)", excellent: "rgba(129, 182, 76, 0.6)", good: "rgba(129, 182, 76, 0.45)",
    inaccuracy: "rgba(247, 198, 49, 0.62)", mistake: "rgba(255, 152, 67, 0.62)", blunder: "rgba(240, 72, 52, 0.6)",
    highlight: "rgba(108, 160, 210, 0.62)",
    correct: "rgba(129, 182, 76, 0.6)", incorrect: "rgba(240, 72, 52, 0.6)",
  },
  /* A puzzle hint lights up the piece to move. */
  hintSquare: "rgba(56, 189, 248, 0.55)",
  /* Review arrows: the better move, and the reply that punishes the played one. */
  arrowBest: "#7cb342",
  arrowThreat: "#e5533d",
  /* Live engine candidates: the first choice is the strong green above, the other two are fainter. */
  arrowCandidate: "rgba(124, 179, 66, 0.5)",
  /* One line's own next moves, fading as they get further away. */
  arrowPlan: ["#7cb342", "rgba(124, 179, 66, 0.75)", "rgba(124, 179, 66, 0.55)", "rgba(124, 179, 66, 0.4)"],
};

export const customPieces = Object.fromEntries(
  ["w", "b"].flatMap(color => ["p", "n", "b", "r", "q", "k"].map(piece => [
    `${color}${piece.toUpperCase()}`,
    function PieceImage() {
      return <Image src={`/images/${color}${piece}.png`} alt="" width={150} height={150}
        unoptimized loading="eager" draggable={false}
        style={{ width: "100%", height: "100%", objectFit: "contain" }} />;
    },
  ])),
);
