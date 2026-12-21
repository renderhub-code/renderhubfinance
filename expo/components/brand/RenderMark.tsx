import Svg, { Defs, LinearGradient, Path, Stop } from "react-native-svg";

/** O "R" do render.os: um traço contínuo com o gradiente azul → magenta, igual ao do sistema. */
export function RenderMark({ height }: { height: number }) {
  // Quadro rente à letra (18 × 17,4), para alinhar com o texto ao lado.
  return (
    <Svg width={(height * 18) / 17.4} height={height} viewBox="7.3 7.3 18 17.4" accessibilityElementsHidden>
      <Defs>
        <LinearGradient id="render-r" x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0" stopColor="#4cc3ff" />
          <Stop offset="0.5" stopColor="#6f8cff" />
          <Stop offset="1" stopColor="#e0337e" />
        </LinearGradient>
      </Defs>
      <Path
        d="M9 23V9h8.2a5 5 0 0 1 1.4 9.8L23.5 23"
        fill="none"
        stroke="url(#render-r)"
        strokeWidth={3.2}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}
