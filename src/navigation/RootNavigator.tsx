import React, { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { DefaultTheme, DarkTheme, NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '../context/AuthContext';
import { getHasSeenWelcome } from '../lib/onboarding';
import { makeStyles, useTheme } from '../theme';
import type { GuideSection } from './navigateToGuide';

import ConnectScreen from '../screens/auth/ConnectScreen';
import RecipesScreen from '../screens/RecipesScreen';
import RecipeDetailScreen from '../screens/RecipeDetailScreen';
import AddRecipeScreen from '../screens/AddRecipeScreen';
import RecipeEditScreen from '../screens/RecipeEditScreen';
import MealPlanScreen from '../screens/MealPlanScreen';
import ShoppingListsScreen from '../screens/ShoppingListsScreen';
import ShoppingListDetailScreen from '../screens/ShoppingListDetailScreen';
import CookbooksScreen from '../screens/CookbooksScreen';
import CookbookDetailScreen from '../screens/CookbookDetailScreen';
import SettingsScreen from '../screens/SettingsScreen';
import WelcomeScreen from '../screens/WelcomeScreen';
import GuideScreen from '../screens/GuideScreen';
import RecipeSuggestionsScreen from '../screens/RecipeSuggestionsScreen';

export type AuthStackParams = {
  Connect: undefined;
};

export type RootStackParams = {
  Welcome: undefined;
  MainTabs: undefined;
  Guide: { section?: GuideSection } | undefined;
};

export type RecipesStackParams = {
  RecipesList: undefined;
  RecipeDetail: { slug: string; name: string; servings?: number };
  AddRecipe: undefined;
  RecipeEdit: { slug: string; name: string; autoParse?: boolean };
  RecipeSuggestions: undefined;
};

export type MealPlanStackParams = {
  MealPlanHome: undefined;
  RecipeDetail: { slug: string; name: string; servings?: number };
  RecipeEdit: { slug: string; name: string; autoParse?: boolean };
};

export type ShoppingStackParams = {
  ShoppingLists: undefined;
  ShoppingListDetail: { listId: string; listName: string };
};

export type CookbooksStackParams = {
  CookbooksList: undefined;
  CookbookDetail: { slug: string; name: string };
};

export type MainTabParams = {
  Recipes: undefined;
  MealPlan: undefined;
  Shopping: undefined;
  Cookbooks: undefined;
  Settings: undefined;
};

const AuthStack = createNativeStackNavigator<AuthStackParams>();
const RootStack = createNativeStackNavigator<RootStackParams>();
const RecipesStack = createNativeStackNavigator<RecipesStackParams>();
const MealPlanStack = createNativeStackNavigator<MealPlanStackParams>();
const ShoppingStack = createNativeStackNavigator<ShoppingStackParams>();
const CookbooksStack = createNativeStackNavigator<CookbooksStackParams>();
const Tab = createBottomTabNavigator<MainTabParams>();

const TAB_ICONS: Record<string, string> = {
  Recipes: '🍽️',
  MealPlan: '📅',
  Shopping: '🛒',
  Cookbooks: '📖',
  Settings: '⚙️',
};

const TAB_LABELS: Record<string, string> = {
  Recipes: 'Recipes',
  MealPlan: 'Meal Plan',
  Shopping: 'Shopping',
  Cookbooks: 'Cookbooks',
  Settings: 'Settings',
};

function RecipesNavigator() {
  return (
    <RecipesStack.Navigator screenOptions={{ headerShown: false }}>
      <RecipesStack.Screen name="RecipesList" component={RecipesScreen} />
      <RecipesStack.Screen name="RecipeDetail" component={RecipeDetailScreen} />
      <RecipesStack.Screen
        name="AddRecipe"
        component={AddRecipeScreen}
        options={{ presentation: 'modal' }}
      />
      <RecipesStack.Screen name="RecipeEdit" component={RecipeEditScreen} />
      <RecipesStack.Screen name="RecipeSuggestions" component={RecipeSuggestionsScreen} />
    </RecipesStack.Navigator>
  );
}

// Recipe screens are registered here as well as in RecipesNavigator so that
// opening a recipe from the meal plan pushes onto this stack and Back returns
// to the meal plan instead of dropping the user on the Recipes list.
function MealPlanNavigator() {
  return (
    <MealPlanStack.Navigator screenOptions={{ headerShown: false }}>
      <MealPlanStack.Screen name="MealPlanHome" component={MealPlanScreen} />
      <MealPlanStack.Screen name="RecipeDetail" component={RecipeDetailScreen as never} />
      <MealPlanStack.Screen name="RecipeEdit" component={RecipeEditScreen as never} />
    </MealPlanStack.Navigator>
  );
}

function ShoppingNavigator() {
  return (
    <ShoppingStack.Navigator screenOptions={{ headerShown: false }}>
      <ShoppingStack.Screen name="ShoppingLists" component={ShoppingListsScreen} />
      <ShoppingStack.Screen name="ShoppingListDetail" component={ShoppingListDetailScreen} />
    </ShoppingStack.Navigator>
  );
}

function CookbooksNavigator() {
  return (
    <CookbooksStack.Navigator screenOptions={{ headerShown: false }}>
      <CookbooksStack.Screen name="CookbooksList" component={CookbooksScreen} />
      <CookbooksStack.Screen name="CookbookDetail" component={CookbookDetailScreen} />
    </CookbooksStack.Navigator>
  );
}

function MainTabs() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <Tab.Navigator
      screenOptions={({ route }) => ({
        headerShown: false,
        tabBarStyle: {
          backgroundColor: colors.tabBar,
          borderTopColor: colors.border,
          borderTopWidth: 1,
          // Fixed height + paddingBottom used to be safe pre-edge-to-edge
          // (Android always reserved space for the system nav bar outside
          // the app's drawable area). Now that edge-to-edge is mandatory
          // (Expo SDK 54+), content draws under the system bar, so a fixed
          // height positioned the tab bar's bottom row of icons/labels
          // right under (and partly behind) the gesture/button nav bar.
          // Adding the real bottom inset restores a fixed 60px usable tap
          // area above the system bar, whatever its actual height is.
          height: 60 + insets.bottom,
          paddingBottom: 8 + insets.bottom,
        },
        tabBarActiveTintColor: colors.tabBarActive,
        tabBarInactiveTintColor: colors.tabBarInactive,
        tabBarLabelStyle: { fontSize: 11, fontWeight: '500' },
        tabBarLabel: TAB_LABELS[route.name] ?? route.name,
        tabBarIcon: ({ focused }) => (
          // The Material 3 pill behind the current tab, in the accent colour.
          // Sized explicitly: React Navigation's icon box is narrower than the pill, and padding
          // alone left the emoji no width, so it disappeared.
          <View style={{ width: 56, height: 28, alignItems: 'center', justifyContent: 'center', borderRadius: 999, backgroundColor: focused ? `${colors.primary}33` : 'transparent' }}>
            <Text style={{ fontSize: 18, opacity: focused ? 1 : 0.5 }}>
              {TAB_ICONS[route.name] ?? '●'}
            </Text>
          </View>
        ),
      })}
    >
      <Tab.Screen name="Recipes" component={RecipesNavigator} />
      <Tab.Screen name="MealPlan" component={MealPlanNavigator} />
      <Tab.Screen name="Shopping" component={ShoppingNavigator} />
      <Tab.Screen name="Cookbooks" component={CookbooksNavigator} />
      <Tab.Screen name="Settings" component={SettingsScreen} />
    </Tab.Navigator>
  );
}

function AuthNavigator() {
  return (
    <AuthStack.Navigator screenOptions={{ headerShown: false }}>
      <AuthStack.Screen name="Connect" component={ConnectScreen} />
    </AuthStack.Navigator>
  );
}

function AuthedNavigator({ initialRouteName }: { initialRouteName: 'Welcome' | 'MainTabs' }) {
  return (
    <RootStack.Navigator screenOptions={{ headerShown: false }} initialRouteName={initialRouteName}>
      <RootStack.Screen name="Welcome" component={WelcomeScreen} />
      <RootStack.Screen name="MainTabs" component={MainTabs} />
      <RootStack.Screen name="Guide" component={GuideScreen} options={{ presentation: 'modal' }} />
    </RootStack.Navigator>
  );
}

export default function RootNavigator() {
  const styles = useStyles();
  const { colors, scheme } = useTheme();
  const { user, loading, justSignedIn } = useAuth();
  const [hasSeenWelcome, setHasSeenWelcomeState] = useState<boolean | null>(null);

  useEffect(() => { getHasSeenWelcome().then(setHasSeenWelcomeState); }, []);

  if (loading || (user && hasSeenWelcome === null)) {
    return (
      <View style={styles.loading}>
        <ActivityIndicator color={colors.primary} size="large" />
      </View>
    );
  }

  // Welcome only ever shows immediately after an explicit sign-in (never for
  // a session auto-restored from a saved token), and only until it's been
  // seen once, ever, on this device.
  const showWelcome = justSignedIn && !hasSeenWelcome;

  // Screens draw their own backgrounds, but the navigator's own surfaces (card,
  // transitions) must match the theme or they flash the library default.
  const base = scheme === 'dark' ? DarkTheme : DefaultTheme;
  const navTheme = {
    ...base,
    colors: { ...base.colors, primary: colors.primary, background: colors.background, card: colors.surface, text: colors.textPrimary, border: colors.border },
  };

  return (
    <NavigationContainer theme={navTheme}>
      {user
        ? <AuthedNavigator initialRouteName={showWelcome ? 'Welcome' : 'MainTabs'} />
        : <AuthNavigator />
      }
    </NavigationContainer>
  );
}

const useStyles = makeStyles((colors) => StyleSheet.create({
  loading: {
    flex: 1,
    backgroundColor: colors.background,
    alignItems: 'center',
    justifyContent: 'center',
  },
}));
