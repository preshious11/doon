import { useState } from 'react';
import { Pressable, type PressableProps, type PressableStateCallbackType, type StyleProp, type ViewStyle } from 'react-native';

import { haptics } from '@/utils/haptics';
import { createPressGuard } from '@/utils/press-guard';

type PressableFeedbackProps = Omit<PressableProps, 'style' | 'android_ripple'> & {
  style?: StyleProp<ViewStyle> | ((state: PressableStateCallbackType) => StyleProp<ViewStyle>);
  haptic?: 'light' | 'selection' | 'none';
  rippleColor?: string;
  /** Let the control fire on every tap (for example a stepper). Everything else ignores an immediate second tap. */
  allowRepeat?: boolean;
};

export function PressableFeedback({
  haptic = 'light',
  rippleColor: _rippleColor,
  allowRepeat = false,
  onPress,
  style,
  ...rest
}: PressableFeedbackProps) {
  const [guard] = useState(() => createPressGuard());
  const guardedPress = guard((event: Parameters<NonNullable<PressableProps['onPress']>>[0]) => {
    if (haptic === 'light') haptics.light();
    else if (haptic === 'selection') haptics.selection();
    return onPress?.(event);
  });
  return (
    <Pressable
      {...rest}
      onPress={
        allowRepeat
          ? (event) => {
              if (haptic === 'light') haptics.light();
              else if (haptic === 'selection') haptics.selection();
              onPress?.(event);
            }
          : guardedPress
      }
      style={style}
    />
  );
}
