/**
 * What a client is told about the server before it has seen any tool: what the server is for and
 * the order the tools are used in. Clients that load tools on demand show the model this text and
 * the tool names only, so the order of work has to be readable from here.
 *
 * Claude Code cuts server instructions at 4096 characters. This text stays under 3600, so a new
 * tool can be named in the order of work without pushing it over. It keeps only the order of work
 * and the rules that hold for every tool; what one tool does, refuses or waits for is said in that
 * tool's description, and nothing here repeats it.
 */
export const SERVER_INSTRUCTIONS = `Platforma Desktop: build and run data analysis projects. A project is an ordered list of blocks; each block is one analysis step with its own configuration, and reads the results of blocks above it.

Order of work:
1. Connection: get_connection_status. If not connected: list_connections, then connect_to_server.
2. Project: list_projects finds a project, create_project makes a new one. create_project_from_template makes one with a template's blocks (a file, or list_templates). Every tool that works on a project takes its projectId.
3. Add blocks: list_available_blocks finds a block; add_block adds it, with params to configure it at creation (get_block_contract shows the params a kind accepts), or bare, in its default state. Add blocks in the order the data flows.
4. Configure a block: get_block_params reads its kind's params; write them whole with set_block_params. For what params do not cover (view state, plugin data, blocks with no params), or when set_block_params refuses: read the data with get_block_state and write it whole with set_block_data. Both writes wait for the outputs to settle and return the block's readiness. A block's choices for its inputs (datasets, columns of blocks above) are in its outputs: get_block_outputs; get_column_values lists a column's values.
   From scratch: add the block bare, read its option outputs, copy the references you need into its params or data. A block offers a result of a block above only once it exists, some only after a run: if an option is missing, run the block above first (run_block, await_block_done). Params and data can name things differently: read the data before writing it.
   Files: list_files finds them, get_file_handles makes import handles to put in the block's params or data. read_file reads a local file or a block's output blob.
5. Check and run: the readiness (get_block_state and both writes) says whether a block can run and, if not, why, in the block's own words. get_project_overview shows the status of every block. run_block starts a block together with the stale blocks above it; await_block_done waits for it.
6. Results: get_block_outputs, then list_columns and query_table for tables, get_block_logs for logs. select_block shows a block to the user, only when they ask.

Result pool: the columns blocks export for the blocks below them. list_pool_columns lists them with their specs, as one block sees them or for the whole project, and tests a column selector of a block's model against them; get_pool_column gives one whole spec. A block's choices are in its own option outputs; a pool column's \`ref\`, or its \`columnId\` when it has a \`ref\`, fits a block field of that form (get_block_contract).
To filter or join large results (columns of many blocks), create_table makes a temporary table of pool columns for query_table; drop_table frees it.

Rules:
- Ids, references and handles come from tool results: copy them, do not compose them. A block param takes the form get_block_contract declares: a column's \`ref\` for a PlRef object, its \`columnId\` for an id string, \`valueIds\` for picked values. Tools that take a column (create_table, get_pool_column, get_column_values) take its \`columnId\`. The one exception: a reference to a result of a block above, {__isRef: true, blockId, name}, may be written by hand when get_block_contract declares that shape and you know the result's name, with the real id of a block above.
- Changing a block's params or data makes its results, and those of blocks that read them, stale until they run again.`;
