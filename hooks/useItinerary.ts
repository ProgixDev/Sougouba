import { Map as MapIcon, Navigation } from 'lucide-react-native';
import { useCallback } from 'react';
import { Linking, Platform } from 'react-native';

import type { VehicleType } from '@/data/types';
import { dialog } from '@/lib/dialog';
import { useT } from '@/lib/i18n/useT';

/** Where to go: a point, and the words that name it in the chooser. */
export interface Destination {
  lat: number;
  lng: number;
  label: string;
}

/**
 * Directions to a stop, in the maps app the courier already drives with.
 *
 * The app draws the route but does not guide turn by turn; the phone's own
 * maps app does. On an iPhone the courier picks Apple Plans or Google Maps; an
 * Android phone has no Apple Plans, so Google Maps opens straight away.
 *
 * Both are https links rather than app schemes: they open the app when it is
 * installed and a browser when it is not, and need no list of other apps
 * declared in the native project, as asking `canOpenURL` first would.
 */
export function useItinerary(vehicle?: VehicleType | null) {
  const t = useT();
  return useCallback(
    (to: Destination) => {
      const open = (url: string) =>
        Linking.openURL(url).catch(() =>
          dialog.notice({ title: t('courier.itinerary.failedTitle'), message: t('courier.itinerary.failedBody'), tone: 'warning' })
        );
      if (Platform.OS !== 'ios') {
        void open(googleMapsUrl(to, vehicle));
        return;
      }
      dialog.choose({
        title: t('courier.itinerary.title'),
        message: to.label,
        options: [
          { label: t('courier.itinerary.appleMaps'), icon: MapIcon, onPress: () => open(appleMapsUrl(to, vehicle)) },
          { label: t('courier.itinerary.googleMaps'), icon: Navigation, onPress: () => open(googleMapsUrl(to, vehicle)) },
        ],
      });
    },
    [t, vehicle]
  );
}

/** Google Maps, from where the phone is: by bike for a bike courier, and the guidance started (`dir_action=navigate`). */
export function googleMapsUrl(to: Destination, vehicle?: VehicleType | null): string {
  const mode = vehicle === 'bike' ? 'bicycling' : 'driving';
  return `https://www.google.com/maps/dir/?api=1&destination=${to.lat},${to.lng}&travelmode=${mode}&dir_action=navigate`;
}

/** Apple Plans, from where the phone is: driving for a scooter or a car; for a bike, the mode the app itself picks. */
export function appleMapsUrl(to: Destination, vehicle?: VehicleType | null): string {
  return `https://maps.apple.com/?daddr=${to.lat},${to.lng}${vehicle === 'bike' ? '' : '&dirflg=d'}`;
}
