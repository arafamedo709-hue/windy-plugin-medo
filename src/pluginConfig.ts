import type { ExternalPluginConfig } from '@windy/interfaces';

const config: ExternalPluginConfig = {
    name: 'windy-plugin-medo-clouds-rain',
    version: '0.1.0',
    icon: '☁️',
    title: 'السحب والمطر بالأرقام',
    description:
        'تحدد مكانك الحالي وتعرض أرقام السحب الكلية والعالية والمتوسطة والمنخفضة والمطر من ECMWF IFS HRES 9KM.',
    author: 'Medo Arafa',
    desktopUI: 'rhpane',
    mobileUI: 'fullscreen',
    routerPath: '/medo-clouds-rain',
    private: true,
};

export default config;
