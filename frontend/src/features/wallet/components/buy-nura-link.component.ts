import { h, componentScope } from 'azerothjs';

// Buy Nura link removed: the external purchase flow (ashbringer.org) is gone.
// Kept as an empty component so existing usages still compile and render nothing.
export default function BuyNuraLink()
{
    return componentScope(() => h('span', { 'aria-hidden': 'true', class: 'hidden' }));
}
