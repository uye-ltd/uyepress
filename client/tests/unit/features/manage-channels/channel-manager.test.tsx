import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { TelegramNotConfiguredError } from '@/entities/channel';
import { ChannelManager } from '@/features/manage-channels';
import { createFakeChannelRepository } from '@tests/support/channel';
import { renderWithProviders } from '@tests/support/providers';

describe('ChannelManager', () => {
  it('validates, adds, edits, moves, checks and deletes a channel', async () => {
    const repository = createFakeChannelRepository();
    await repository.create({ title: 'Main', chat_id: '@uyepress', is_test: false });
    const user = userEvent.setup();
    renderWithProviders(<ChannelManager />, { channelRepository: repository });

    await user.click(screen.getByRole('button', { name: 'Add channel' }));
    const added = within(await screen.findByRole('form', { name: 'New channel' }));
    await user.click(added.getByRole('button', { name: 'Add channel' }));
    expect(await added.findByText(/Enter a title/i)).toBeVisible();
    await user.type(added.getByRole('textbox', { name: 'Title' }), 'Tests');
    await user.type(added.getByRole('textbox', { name: 'Chat ID' }), '@uyepress_test');
    await user.click(added.getByRole('switch', { name: 'Test channel' }));
    await user.click(added.getByRole('button', { name: 'Add channel' }));

    await user.click(await screen.findByRole('button', { name: 'Move Tests up' }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Move Tests up' })).toBeDisabled();
    });

    await user.click(screen.getByRole('button', { name: 'Edit Tests' }));
    const edit = within(await screen.findByRole('form', { name: 'Edit channel' }));
    await user.clear(edit.getByRole('textbox', { name: 'Title' }));
    await user.type(edit.getByRole('textbox', { name: 'Title' }), 'Sandbox');
    await user.click(edit.getByRole('button', { name: 'Save' }));

    await user.click(await screen.findByRole('button', { name: 'Check Sandbox' }));
    expect(await screen.findByText(/The bot can post to/)).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Delete Sandbox' }));
    const dialog = within(await screen.findByRole('alertdialog', { name: 'Delete this channel?' }));
    await user.click(dialog.getByRole('button', { name: 'Delete' }));
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: 'Delete Sandbox' })).not.toBeInTheDocument();
    });
  });

  it('shows missing posting rights and can cancel the edit', async () => {
    const repository = createFakeChannelRepository([], {
      ok: false,
      title: null,
      username: null,
      chat_type: null,
      problems: [{ code: 'cannot_post', message: 'Posting rights are required' }],
    });
    await repository.create({ title: 'Main', chat_id: '@uyepress', is_test: false });
    const user = userEvent.setup();
    renderWithProviders(<ChannelManager />, { channelRepository: repository });
    await user.click(await screen.findByRole('button', { name: 'Check Main' }));
    expect(await screen.findByText('Posting rights are required')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Edit Main' }));
    const dialog = within(await screen.findByRole('dialog'));
    await user.click(dialog.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('offers to retry loading channels and shows an empty list after recovery', async () => {
    const repository = createFakeChannelRepository();
    vi.spyOn(repository, 'list').mockRejectedValueOnce(new Error('Offline'));
    renderWithProviders(<ChannelManager />, { channelRepository: repository });

    expect(await screen.findByText('Could not load channels')).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText(/No channels yet/)).toBeVisible();
  });

  it('explains how to configure Telegram when the check returns 503', async () => {
    const repository = createFakeChannelRepository([], new TelegramNotConfiguredError());
    await repository.create({ title: 'Main', chat_id: '@uyepress', is_test: false });
    renderWithProviders(<ChannelManager />, { channelRepository: repository });
    await userEvent.click(await screen.findByRole('button', { name: 'Check Main' }));
    expect(await screen.findByText('UYEPRESS_TELEGRAM__BOT_TOKEN')).toBeVisible();
  });
});

it('reports a rejected channel save and preserves the dialog for correction', async () => {
  const repository = createFakeChannelRepository();
  vi.spyOn(repository, 'create').mockRejectedValueOnce(new Error('Offline'));
  const user = userEvent.setup();
  renderWithProviders(<ChannelManager />, { channelRepository: repository });

  await user.click(screen.getByRole('button', { name: 'Add channel' }));
  const form = within(await screen.findByRole('form', { name: 'New channel' }));
  await user.type(form.getByRole('textbox', { name: 'Title' }), 'Main');
  await user.type(form.getByRole('textbox', { name: 'Chat ID' }), '@uyepress');
  await user.click(form.getByRole('button', { name: 'Add channel' }));
  expect(await form.findByRole('alert')).toHaveTextContent('Something unexpected happened');
  expect(form.getByRole('textbox', { name: 'Chat ID' })).toHaveValue('@uyepress');
});

it('reports a check failure without showing the missing-token notice', async () => {
  const repository = createFakeChannelRepository([], new Error('Offline'));
  await repository.create({ title: 'Main', chat_id: '@uyepress', is_test: false });
  renderWithProviders(<ChannelManager />, { channelRepository: repository });

  await userEvent.click(await screen.findByRole('button', { name: 'Check Main' }));
  expect(await screen.findByRole('status')).toHaveTextContent('Something unexpected happened');
  expect(screen.queryByText('Telegram is not configured.')).not.toBeInTheDocument();
});

describe('ChannelManager stale state', () => {
  it('forgets a check outcome once the chat id is edited', async () => {
    const repository = createFakeChannelRepository();
    await repository.create({ title: 'Main', chat_id: '@uyepress', is_test: false });
    const user = userEvent.setup();
    renderWithProviders(<ChannelManager />, { channelRepository: repository });
    await user.click(await screen.findByRole('button', { name: 'Check Main' }));
    expect(await screen.findByText(/The bot can post to/)).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Edit Main' }));
    const edit = within(await screen.findByRole('form', { name: 'Edit channel' }));
    await user.clear(edit.getByRole('textbox', { name: 'Chat ID' }));
    await user.type(edit.getByRole('textbox', { name: 'Chat ID' }), '@other');
    await user.click(edit.getByRole('button', { name: 'Save' }));

    await waitFor(() => {
      expect(screen.queryByText(/The bot can post to/)).not.toBeInTheDocument();
    });
  });

  it('blocks every move button while one move runs', async () => {
    const repository = createFakeChannelRepository();
    await repository.create({ title: 'One', chat_id: '@channel_one', is_test: false });
    await repository.create({ title: 'Two', chat_id: '@channel_two', is_test: false });
    await repository.create({ title: 'Three', chat_id: '@channel_three', is_test: false });
    const release = Promise.withResolvers<undefined>();
    const update = repository.update.bind(repository);
    vi.spyOn(repository, 'update').mockImplementation(async (id, input) => {
      await release.promise;
      return update(id, input);
    });
    const user = userEvent.setup();
    renderWithProviders(<ChannelManager />, { channelRepository: repository });

    await user.click(await screen.findByRole('button', { name: 'Move Two up' }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Move Three up' })).toBeDisabled();
    });
    expect(screen.getByRole('button', { name: 'Move One down' })).toBeDisabled();
    release.resolve(undefined);
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Move Three up' })).toBeEnabled();
    });
  });
});
