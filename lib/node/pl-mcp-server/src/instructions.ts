/**
 * What a client is told about the server before it has seen any tool: what the server is for and
 * the order the tools are used in. Clients that load tools on demand show the model this text and
 * the tool names only, so the order of work has to be readable from here.
 *
 * Kept under 4096 characters, the length some clients cut instructions at, with the order of work
 * first. It repeats nothing a tool description says about that tool's own arguments.
 */
export const SERVER_INSTRUCTIONS = `Platforma Desktop: build and run data analysis projects. A project is an ordered list of blocks; each block is one analysis step with its own configuration, and reads the results of blocks above it.

Order of work:
1. Connection: get_connection_status. If not connected: list_connections, then connect_to_server.
2. Project: list_projects finds a project, create_project makes a new one. Every tool that works on a project takes its projectId.
3. Add blocks: list_available_blocks finds a block; add_block adds it, with params to configure it at creation (get_block_contract shows the params a kind accepts), or bare, in its default state. Add blocks in the order the data flows.
4. Configure a block: get_block_params returns its kind's params; change them and write them whole with set_block_params, which merges them into the block's data. For the rest (view state, plugin data, blocks with no params) or when set_block_params refuses, read the data with get_block_state and write it whole with set_block_data. A plugin's data is written with its handle as pluginId. Both writes wait for the block's outputs to settle and return its readiness. The choices a block offers for its inputs (datasets, columns of blocks above) are in its outputs: get_block_outputs; get_column_values lists the values of a column.
   From scratch: add the block bare, read its options outputs, copy the references you need into its params or data and write them. A block offers results of blocks above only once they exist, and some blocks publish results only from their run: if an option is missing and the block above has not run, run it first (run_block, await_block_done). Params and data names can differ: read the data before writing it.
   Files: list_files finds them, get_file_handles makes import handles, and the handles go into the block's params or data. read_file reads a local file or a block's output blob.
5. Check and run: the readiness (get_block_state and both writes) says whether a block can run and, if not, why, in the block's own words. get_project_overview shows the status of every block. run_block starts a block together with the stale blocks above it; await_block_done waits for it (waitForImports: also for its file uploads).
6. Results: get_block_outputs, then list_columns and query_table for tables, get_block_logs for logs.

Result pool: the columns blocks export for the blocks below them. list_pool_columns lists them with their specs, as one block sees them or for the whole project, and tests a column selector of a block's model against them; get_pool_column gives one whole spec. Use them to see what data a project has or to write a block's selector, not to configure a block: its choices are in its option outputs.
To filter or join large results (columns of many blocks), create_table makes a temporary table of pool columns for query_table; drop_table frees it.

Rules:
- Project ids, block ids, references to blocks and columns, and table handles come from tool results. Copy them; do not compose them. The one exception: a reference to a result of a block above, {__isRef: true, blockId, name}, may be written by hand when get_block_contract declares that shape and you know the result's name, with the real id of a block above.
- set_block_params and set_block_data replace: send the whole params or data, not the changed part, or an update expression to change some fields. A set_block_data write that leaves out a top-level key is refused unless the key is named in removeKeys.
- Large results come as an outline of keys, types and sizes; read the part you need with transform.
- Changing a block's params or data can make its results, and the results of blocks that read them, stale until they run again.
- Waits are bounded: a wait that runs out returns what is still pending (timedOut or settled: false), not an error. Call again.
- Only blocks on the current block API can be added or written.
- select_block shows a block to the user in the application; use it only when the user asks to be shown something. This server does not drive the application window.`;
