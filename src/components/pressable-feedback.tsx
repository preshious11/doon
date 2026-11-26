import { Pressable, type PressableProps, type PressableStateCallbackType, type StyleProp, type ViewStyle } from 'react-native';

import { haptics } from '@/utils/haptics';

type PressableFeedbackProps = Omit<PressableProps, 'style' | 'android_ripple'> & {
  style?: StyleProp<ViewStyle> | ((state: PressableStateCallbackType) => StyleProp<ViewStyle>);
  haptic?: 'light' | 'selection' | 'none';
  rippleColor?: string;
};

export function PressableFeedback({
  haptic = 'light',
  rippleColor: _rippleColor,
  onPress,
  style,
  ...rest
}: PressableFeedbackProps) {
  return (
    <Pressable
      {...rest}
      onPress={(event) => {
        if (haptic === 'light') haptics.light();
        else if (haptic === 'selection') haptics.selection();
        onPress?.(event);
      }}
      style={style}
    />
  );
}
