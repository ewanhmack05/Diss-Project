import { useRef } from "react";
import { SAVED_PAGE_SIZE } from "./paging";
import SavedPager from "./SavedPager";

interface GroupPagerProps {
	page: number;
	total: number;
	loading?: boolean;
	onPage: (page: number) => void;
}

// Under a group's rows when they don't fit on one page. Goes back up to the
// group's name, so the next page is read from its top.
function GroupPager({ page, total, loading = false, onPage }: GroupPagerProps) {
	const ref = useRef<HTMLLIElement | null>(null);
	return (
		<li ref={ref} className="group-pager">
			<SavedPager
				page={page}
				total={total}
				pageSize={SAVED_PAGE_SIZE}
				loading={loading}
				onPage={(next) => {
					onPage(next);
					ref.current?.closest(".gl-group")?.scrollIntoView({ block: "start" });
				}}
			/>
		</li>
	);
}

export default GroupPager;
