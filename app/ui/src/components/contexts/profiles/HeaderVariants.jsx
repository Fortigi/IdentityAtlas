import UnitVariants from './UnitVariants';
import { useUnitVariants } from './useUnitVariants';
import { profileFor } from './profiles';

// "This unit as" at the top of a unit's page, under its title: a project held
// as its people and as its resources says so before anything else, and the
// switch opens the other. Nothing shows for a unit held as one kind only. Only
// for a unit or an application (a context with a profile): a tag or segment
// page reads no links.
export default function HeaderVariants({ attrs, onOpenDetail }) {
  const profile = profileFor(attrs.contextCategory);
  return profile ? <ProfiledVariants attrs={attrs} onOpenDetail={onOpenDetail} label={profile.variantsLabel} /> : null;
}

function ProfiledVariants({ attrs, onOpenDetail, label }) {
  const { variants } = useUnitVariants(attrs);
  return <UnitVariants variants={variants} onOpenDetail={onOpenDetail} label={label} />;
}
