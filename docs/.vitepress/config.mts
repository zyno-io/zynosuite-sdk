import { defineConfig } from 'vitepress';
export default defineConfig({
    base: '/zynosuite-sdk/',
    title: 'ZynoSuite SDK',
    description:
        'TypeScript SDK for ZynoSuite. The Customer App SDK builds customer-facing websites and apps: CRM login, customer profiles and CMS content. The Tenant Integration SDK lets a business manage its CRM data from its own server.',
    cleanUrls: true,
    themeConfig: {
        socialLinks: [{ icon: 'github', link: 'https://github.com/zyno-io/zynosuite-sdk' }],
        nav: [
            { text: 'App SDK', link: '/guide/quickstart' },
            { text: 'CMS', link: '/guide/schemas' },
            { text: 'Login', link: '/guide/sessions' },
            { text: 'Profile', link: '/guide/crm' },
            { text: 'Integration SDK', link: '/guide/integration' },
            {
                text: 'Reference',
                items: [
                    { text: 'TypeScript reference', link: '/api/' },
                    { text: 'ZynoSuite API reference (HTTP)', link: 'https://api-docs.zyno.app' }
                ]
            }
        ],
        sidebar: [
            {
                text: 'App SDK',
                items: [
                    { text: 'Overview', link: '/' },
                    { text: 'Quickstart', link: '/guide/quickstart' },
                    { text: 'App setup', link: '/guide/app-setup' },
                    { text: 'Create the client', link: '/guide/client' },
                    { text: 'Customer profile (CRM)', link: '/guide/crm' }
                ]
            },
            {
                text: 'CMS',
                items: [
                    { text: 'CMS setup and typed schemas', link: '/guide/schemas' },
                    { text: 'Reading content', link: '/guide/content' },
                    { text: 'Saved user data', link: '/guide/owned' },
                    { text: 'Media', link: '/guide/media' }
                ]
            },
            {
                text: 'Login and runtime',
                items: [
                    { text: 'Login and logout', link: '/guide/sessions' },
                    { text: 'Browser, native and server', link: '/guide/runtimes' },
                    { text: 'Errors and retries', link: '/guide/errors' }
                ]
            },
            {
                text: 'Integration SDK',
                items: [
                    { text: 'Overview and setup', link: '/guide/integration' },
                    { text: 'Credentials and permissions', link: '/guide/integration-auth' },
                    { text: 'Working with CRM data', link: '/guide/integration-crm' },
                    { text: 'Files and exports', link: '/guide/integration-files' },
                    { text: 'Errors, retries and cancelling', link: '/guide/integration-errors' }
                ]
            },
            {
                text: 'Reference',
                items: [
                    { text: 'TypeScript reference', link: '/api/' },
                    { text: 'App SDK exports', link: '/api/customer-app/' },
                    { text: 'Integration SDK exports', link: '/api/integration/' },
                    { text: 'ZynoSuite API reference (HTTP)', link: 'https://api-docs.zyno.app' }
                ]
            }
        ],
        search: { provider: 'local' }
    }
});
