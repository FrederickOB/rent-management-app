import { Redirect } from 'expo-router';
import { ActivityIndicator, View } from 'react-native';
import { useSession } from '../src/session';
import { colours } from '../src/theme';

export default function Index() {
  const { me, loading } = useSession();
  if (loading) {
    return (
      <View
        style={{
          flex: 1,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: colours.background,
        }}
      >
        <ActivityIndicator color={colours.mutedForeground} />
      </View>
    );
  }
  return <Redirect href={me ? '/home' : '/sign-in'} />;
}
