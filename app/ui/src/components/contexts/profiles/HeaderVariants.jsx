import UnitVariants from './UnitVariants';
import { useUnitVariants } from './useUnitVariants';
import { profileFor } from './profiles';

// "This unit as" at the top of a unit's page, under its title: a project held
// as its people and as its resources says so before anything else, and the
// switch opens the other. Nothing shows for a unit held as one kind only. For
// a unit or an application (a context with a profile): the header leaves it out
// of a tag or segment page, which reads no links.
export default function HeaderVariants({ attrs, onOpenDetail }) {
  const { variants } = useUnitVariants(attrs);
  const label = profileFor(attrs.contextCategory)?.variantsLabel;
  return <UnitVariants variants={variants} onOpenDetail={onOpenDetail} label={label} />;
}
