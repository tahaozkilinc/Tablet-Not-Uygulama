/** Uygulamanin sade cizgi ikonlari (24x24, yuvarlak uclu). */
import Svg, { Circle, Path, Rect } from 'react-native-svg';

export type IconName =
  | 'plus'
  | 'x'
  | 'check'
  | 'checkCircle'
  | 'circle'
  | 'chevronRight'
  | 'chevronLeft'
  | 'search'
  | 'pen'
  | 'eraser'
  | 'undo'
  | 'redo'
  | 'sparkle'
  | 'settings'
  | 'trash'
  | 'share'
  | 'bell'
  | 'calendar'
  | 'doc'
  | 'refresh'
  | 'list'
  | 'copy'
  | 'mail'
  | 'panel'
  | 'globe'
  | 'question'
  | 'more'
  | 'hand'
  | 'person'
  | 'flag'
  | 'palette'
  | 'card'
  | 'info'
  | 'eye'
  | 'eyeOff'
  | 'alert'
  | 'external'
  | 'logout'
  | 'type'
  | 'wifiOff';

interface Props {
  name: IconName;
  size?: number;
  color?: string;
  strokeWidth?: number;
}

export function Icon({ name, size = 22, color = '#1F1C17', strokeWidth = 1.8 }: Props) {
  const p = { stroke: color, strokeWidth, fill: 'none', strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
  const body = (() => {
    switch (name) {
      case 'plus':
        return <Path d="M12 5v14M5 12h14" {...p} />;
      case 'x':
        return <Path d="M6 6l12 12M18 6L6 18" {...p} />;
      case 'check':
        return <Path d="M5 12.5l4.5 4.5L19 7.5" {...p} />;
      case 'checkCircle':
        return (
          <>
            <Circle cx={12} cy={12} r={9} fill={color} stroke={color} strokeWidth={strokeWidth} />
            <Path d="M8 12.3l2.8 2.8L16.2 9.5" {...p} stroke="#FFFFFF" />
          </>
        );
      case 'circle':
        return <Circle cx={12} cy={12} r={9} {...p} />;
      case 'chevronRight':
        return <Path d="M9 6l6 6-6 6" {...p} />;
      case 'chevronLeft':
        return <Path d="M15 6l-6 6 6 6" {...p} />;
      case 'search':
        return (
          <>
            <Circle cx={11} cy={11} r={6.5} {...p} />
            <Path d="M16 16l4 4" {...p} />
          </>
        );
      case 'pen':
        return (
          <>
            <Path d="M4 20l4.2-1L18.6 8.6a2 2 0 0 0 0-2.8l-.4-.4a2 2 0 0 0-2.8 0L5 15.8 4 20z" {...p} />
            <Path d="M13.5 7.5l3 3" {...p} />
          </>
        );
      case 'eraser':
        return (
          <>
            <Path d="M5.3 15.3l8.5-8.5a1.8 1.8 0 0 1 2.5 0l2.9 2.9a1.8 1.8 0 0 1 0 2.5L12 19.4H8.9z" {...p} />
            <Path d="M9.5 10.9l4.6 4.6M12 19.4h8" {...p} />
          </>
        );
      case 'undo':
        return <Path d="M9 14L4 9l5-5M4 9h10.5a5.5 5.5 0 0 1 0 11H11" {...p} />;
      case 'redo':
        return <Path d="M15 14l5-5-5-5M20 9H9.5a5.5 5.5 0 0 0 0 11H13" {...p} />;
      case 'sparkle':
        return (
          <>
            <Path d="M11 3.5l1.9 5.1L18 10.5l-5.1 1.9L11 17.5l-1.9-5.1L4 10.5l5.1-1.9z" {...p} />
            <Path d="M18.5 15.5l.7 1.8 1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7z" {...p} strokeWidth={strokeWidth * 0.8} />
          </>
        );
      case 'settings':
        return (
          <>
            <Path d="M4 7h9M19 7h1M4 17h3M13 17h7" {...p} />
            <Circle cx={16} cy={7} r={2.5} {...p} />
            <Circle cx={10} cy={17} r={2.5} {...p} />
          </>
        );
      case 'trash':
        return <Path d="M5 7h14M10 7V5h4v2M7 7l1 12.5h8L17 7M10.5 11v5M13.5 11v5" {...p} />;
      case 'share':
        return <Path d="M12 15V4M8 8l4-4 4 4M6 11v8.5h12V11" {...p} />;
      case 'bell':
        return <Path d="M6 16v-5a6 6 0 0 1 12 0v5l1.5 2h-15zM10 20.5a2 2 0 0 0 4 0" {...p} />;
      case 'calendar':
        return (
          <>
            <Rect x={4} y={5} width={16} height={15} rx={2.5} {...p} />
            <Path d="M4 10h16M8.5 3v4M15.5 3v4" {...p} />
          </>
        );
      case 'doc':
        return <Path d="M6.5 3h7.5l4.5 4.5V21h-12zM14 3v4.5h4.5M9.5 12h5M9.5 16h5" {...p} />;
      case 'refresh':
        return <Path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3M20 4v5h-5" {...p} />;
      case 'list':
        return (
          <>
            <Path d="M9.5 6.5h10M9.5 12h10M9.5 17.5h10" {...p} />
            <Circle cx={5} cy={6.5} r={1.1} fill={color} stroke="none" />
            <Circle cx={5} cy={12} r={1.1} fill={color} stroke="none" />
            <Circle cx={5} cy={17.5} r={1.1} fill={color} stroke="none" />
          </>
        );
      case 'copy':
        return (
          <>
            <Rect x={8.5} y={8.5} width={11.5} height={11.5} rx={2} {...p} />
            <Path d="M15.5 8.5V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v7.5a2 2 0 0 0 2 2h2.5" {...p} />
          </>
        );
      case 'mail':
        return (
          <>
            <Rect x={3.5} y={5.5} width={17} height={13} rx={2} {...p} />
            <Path d="M4 7.5l8 5.5 8-5.5" {...p} />
          </>
        );
      case 'panel':
        return (
          <>
            <Rect x={3.5} y={4.5} width={17} height={15} rx={2.5} {...p} />
            <Path d="M14.5 4.5v15" {...p} />
          </>
        );
      case 'globe':
        return (
          <>
            <Circle cx={12} cy={12} r={8.5} {...p} />
            <Path d="M3.5 12h17M12 3.5c2.5 2.6 3.5 5.4 3.5 8.5s-1 5.9-3.5 8.5c-2.5-2.6-3.5-5.4-3.5-8.5s1-5.9 3.5-8.5z" {...p} />
          </>
        );
      case 'question':
        return (
          <>
            <Circle cx={12} cy={12} r={8.5} {...p} />
            <Path d="M9.6 9.5a2.5 2.5 0 1 1 3.4 2.3c-.6.3-1 .8-1 1.5v.4" {...p} />
            <Circle cx={12} cy={16.6} r={0.9} fill={color} stroke="none" />
          </>
        );
      case 'palette':
        return (
          <>
            <Path d="M12 3.5a8.5 8.5 0 1 0 0 17c1.2 0 1.7-1 1.2-1.9-.5-1 .2-2.1 1.3-2.1h2a4 4 0 0 0 4-4c0-5-3.9-9-8.5-9z" {...p} />
            <Circle cx={7.6} cy={11.2} r={1.1} fill={color} stroke="none" />
            <Circle cx={10.4} cy={7.4} r={1.1} fill={color} stroke="none" />
            <Circle cx={15} cy={7.6} r={1.1} fill={color} stroke="none" />
          </>
        );
      case 'card':
        return (
          <>
            <Rect x={3} y={5.5} width={18} height={13} rx={2.2} {...p} />
            <Path d="M3 10h18M6.5 14.5h4" {...p} />
          </>
        );
      case 'info':
        return (
          <>
            <Circle cx={12} cy={12} r={9} {...p} />
            <Path d="M12 11v5.5" {...p} />
            <Circle cx={12} cy={7.8} r={1.1} fill={color} stroke="none" />
          </>
        );
      case 'eye':
        return (
          <>
            <Path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" {...p} />
            <Circle cx={12} cy={12} r={3} {...p} />
          </>
        );
      case 'eyeOff':
        return (
          <>
            <Path d="M10.6 5.6c.46-.06.93-.1 1.4-.1 6 0 9.5 6.5 9.5 6.5a17 17 0 0 1-2.4 3.2M6.6 6.6C4 8.3 2.5 12 2.5 12S6 18.5 12 18.5c1.9 0 3.5-.6 4.9-1.5" {...p} />
            <Path d="M9.9 9.9a3 3 0 0 0 4.2 4.2M3.5 3.5l17 17" {...p} />
          </>
        );
      case 'alert':
        return (
          <>
            <Path d="M10.3 4.2L2.8 17.4A2 2 0 0 0 4.5 20.4h15a2 2 0 0 0 1.7-3L13.7 4.2a2 2 0 0 0-3.4 0z" {...p} />
            <Path d="M12 9.5v4.5" {...p} />
            <Circle cx={12} cy={17} r={1.1} fill={color} stroke="none" />
          </>
        );
      case 'wifiOff':
        return (
          <>
            <Path d="M2.5 8.8a14.5 14.5 0 0 1 19 0M5.8 12.3a9.6 9.6 0 0 1 12.4 0M9.2 15.8a4.8 4.8 0 0 1 5.6 0M3.5 3.5l17 17" {...p} />
            <Circle cx={12} cy={19.3} r={1.1} fill={color} stroke="none" />
          </>
        );
      case 'type':
        return <Path d="M5 7V5h14v2M12 5v14M9 19h6" {...p} />;
      case 'logout':
        return <Path d="M14 4.5H17.5a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H14M10 16.5L5.5 12 10 7.5M5.5 12H15" {...p} />;
      case 'external':
        return <Path d="M14 4.5h5.5V10M19.5 4.5L11 13M17 14.5v3.5a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 5 18V9a1.5 1.5 0 0 1 1.5-1.5H10" {...p} />;
      case 'flag':
        return <Path d="M5.5 21V4.5M5.5 4.5h11l-2.2 4 2.2 4h-11" {...p} />;
      case 'more':
        return (
          <>
            <Circle cx={6} cy={12} r={1.4} fill={color} stroke="none" />
            <Circle cx={12} cy={12} r={1.4} fill={color} stroke="none" />
            <Circle cx={18} cy={12} r={1.4} fill={color} stroke="none" />
          </>
        );
      case 'person':
        return (
          <>
            <Circle cx={12} cy={8.5} r={3.8} {...p} />
            <Path d="M4.5 20c.9-3.6 4-5.8 7.5-5.8s6.6 2.2 7.5 5.8" {...p} />
          </>
        );
      case 'hand':
        return (
          <Path
            d="M8 12V6.5a1.5 1.5 0 0 1 3 0V11M11 10.5V5a1.5 1.5 0 0 1 3 0v5.5M14 10.5V6.5a1.5 1.5 0 0 1 3 0V14a6 6 0 0 1-6 6h-.5a5.5 5.5 0 0 1-4.6-2.5L4 14.5a1.5 1.5 0 0 1 2.4-1.8L8 14.5"
            {...p}
          />
        );
    }
  })();
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      {body}
    </Svg>
  );
}
