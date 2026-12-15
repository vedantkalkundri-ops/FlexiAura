
import "./PixelCat.css";

function PixelCat({ state = "idle" }) {
  return (
    <div className={`pixel-cat-wrapper ${state}`}>
      <svg
        className="pixel-cat-art"
        viewBox="0 0 160 144"
        xmlns="http://www.w3.org/2000/svg"
        shapeRendering="crispEdges"
      >
        {/* Tail */}
        <g className="cat-tail">
          <rect x="104" y="48" width="8" height="8" fill="#17121f"/>
          <rect x="112" y="40" width="8" height="8" fill="#17121f"/>
          <rect x="120" y="40" width="8" height="8" fill="#17121f"/>
          <rect x="128" y="48" width="8" height="8" fill="#17121f"/>
          <rect x="128" y="56" width="8" height="8" fill="#17121f"/>
        </g>

        {/* Ears */}
        <rect x="32" y="32" width="8" height="16" fill="#17121f"/>
        <rect x="40" y="24" width="8" height="24" fill="#17121f"/>
        <rect x="48" y="32" width="8" height="16" fill="#17121f"/>

        <rect x="80" y="24" width="8" height="24" fill="#17121f"/>
        <rect x="88" y="32" width="8" height="16" fill="#17121f"/>

        {/* Head */}
        <rect x="32" y="40" width="64" height="48" fill="#17121f"/>
        <rect x="24" y="48" width="80" height="32" fill="#17121f"/>

        {/* Eyes */}
        <rect x="40" y="56" width="8" height="8" fill="#b69aff"/>
        <rect x="80" y="56" width="8" height="8" fill="#b69aff"/>

        {/* Nose */}
        <rect x="64" y="72" width="8" height="8" fill="#a47be8"/>

        {/* Body */}
        <rect x="40" y="88" width="64" height="32" fill="#17121f"/>
        <rect x="48" y="120" width="16" height="16" fill="#17121f"/>
        <rect x="88" y="120" width="16" height="16" fill="#17121f"/>

        {/* Paws */}
        <rect x="32" y="128" width="24" height="8" fill="#17121f"/>
        <rect x="80" y="128" width="24" height="8" fill="#17121f"/>
      </svg>

      <div className="cat-shadow"/>
    </div>
  );
}

export default PixelCat;
